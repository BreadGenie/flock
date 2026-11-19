"""Copy original checkpoint acceptance results into Usage Sequence."""

import json
import os
import re
import shutil

import frappe

from jetbridge_control.authority.operations import digest
from jetbridge_control.metering.receipts import accepted

BATCH_SIZE = 10000


def execute():
    copy_receipts()


def copy_receipts(*, project=None):
    """Stage in Operation order, then write in Usage Sequence order.

    The two primary keys are independent hashes. Sorting the intermediate
    receipts avoids millions of random reads and writes to the live tables.
    The connection owns the staging table and a restart can repeat either pass.
    """
    minimum_free = int(os.environ.get('JETBRIDGE_MIGRATION_MIN_FREE_BYTES', '0'))

    def check_space():
        if minimum_free and shutil.disk_usage('/').free < minimum_free:
            raise RuntimeError('checkpoint_receipt_backfill_disk_budget')

    frappe.db.sql("""CREATE TEMPORARY TABLE IF NOT EXISTS jb_checkpoint_receipt_backfill (
        entry VARBINARY(32) PRIMARY KEY, project VARCHAR(140) NOT NULL,
        quantity VARCHAR(20) NOT NULL, disposition ENUM('measured','waived') NOT NULL
        ) ENGINE=Aria TRANSACTIONAL=0 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci""")
    after = ''
    copied = 0
    scanned = 0
    try:
        while True:
            check_space()
            scope = 'AND project=%s' if project else ''
            force = '' if project else 'FORCE INDEX (PRIMARY)'
            params = (after, *((project,) if project else ()), BATCH_SIZE)
            rows = frappe.db.sql(f"""SELECT name, project, operation_id, result
                FROM `tabOperation` {force}
                WHERE name>%s AND operation_id LIKE 'usage-%%' AND status='accepted' {scope}
                ORDER BY name LIMIT %s""", params, as_dict=True)
            if not rows:
                break
            staged = []
            for row in rows:
                result = json.loads(row.result)
                if not isinstance(result, dict):
                    continue
                entry = result.get('entry')
                quantity = result.get('quantity')
                disposition = result.get('disposition')
                if (not isinstance(entry, str) or not re.fullmatch(r'[0-9a-f]{64}', entry)
                        or not isinstance(quantity, str) or not quantity.isascii()
                        or not quantity.isdecimal() or len(quantity) > 20
                        or disposition not in ('measured', 'waived')
                        or result != accepted(entry, quantity, disposition)
                        or row.operation_id != 'usage-' + entry
                        or row.name != digest([row.project, row.operation_id])):
                    continue
                staged.append((entry, row.project, quantity, disposition))
            if staged:
                marks = ','.join(['(UNHEX(%s),%s,%s,%s)'] * len(staged))
                frappe.db.sql(f'INSERT INTO jb_checkpoint_receipt_backfill VALUES {marks}',
                              tuple(value for row in staged for value in row))
            after = rows[-1].name
            scanned += len(rows)
            frappe.db.commit()
            if scanned % 500000 == 0:
                print(f'Checkpoint receipt staging: {scanned} scanned', flush=True)

        after = ''
        while True:
            check_space()
            bounds = frappe.db.sql("""SELECT HEX(entry) FROM jb_checkpoint_receipt_backfill
                WHERE entry>UNHEX(%s) ORDER BY entry LIMIT %s""", (after, BATCH_SIZE))
            if not bounds:
                break
            last = bounds[-1][0]
            frappe.db.sql("""UPDATE jb_checkpoint_receipt_backfill r
                STRAIGHT_JOIN `tabUsage Sequence` s ON s.name=CONVERT(HEX(r.entry) USING utf8mb4) COLLATE utf8mb4_unicode_ci
                STRAIGHT_JOIN `tabUsage Generation` g ON g.name=s.generation AND g.project=r.project
                SET s.accepted_quantity=r.quantity,s.accepted_disposition=r.disposition
                WHERE r.entry>UNHEX(%s) AND r.entry<=UNHEX(%s) AND s.accepted_quantity IS NULL""", (after, last))
            copied += frappe.db._cursor.rowcount
            after = last
            frappe.db.commit()
            if copied and copied % 500000 == 0:
                print(f'Checkpoint receipt backfill: {copied} copied', flush=True)
        print(f'Checkpoint receipt backfill: {copied} copied', flush=True)
        return copied
    finally:
        frappe.db.rollback()
        frappe.db.sql('DROP TEMPORARY TABLE IF EXISTS jb_checkpoint_receipt_backfill')
