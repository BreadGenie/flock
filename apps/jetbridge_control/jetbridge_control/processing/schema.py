"""Additive, processing-owned tables. Each transition commits with its audit entry."""
import frappe


def migrate():
    for statement in (
        """create table if not exists jb_processing_pool (
            name varchar(64) primary key
        ) engine=InnoDB""",
        """create table if not exists jb_processing_run (
            id char(32) primary key, kind varchar(32) not null, project varchar(140) not null,
            session varchar(140) not null, pool varchar(64) not null, gateway char(32) not null,
            configuration text not null, output_refs text not null, state varchar(16) not null,
            active_scope char(64) unique, owner_until bigint not null,
            attempt char(32), attempt_count int not null default 0, retry_at bigint not null default 0,
            index pool_state (pool,state,owner_until)
        ) engine=InnoDB""",
        """create table if not exists jb_processing_attempt (
            id char(32) primary key, run char(32) not null, ordinal int not null,
            state varchar(16) not null, credential_hash char(64) not null,
            lease_until bigint not null, unique (run,ordinal)
        ) engine=InnoDB""",
        """create table if not exists jb_processing_audit (
            sequence bigint primary key auto_increment, run char(32) not null,
            attempt char(32), event varchar(32) not null, at_ms bigint not null,
            index run_events (run,sequence)
        ) engine=InnoDB""",
    ):
        frappe.db.sql(statement)
