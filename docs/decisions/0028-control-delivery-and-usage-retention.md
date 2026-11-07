# 0028 — Control delivery contracts and checkpoint receipt custody

Amends the Outbox contract in 0004 and the acceptance and retention contracts
in 0005. It preserves the source retirement contract in 0020 and the
observation and checkpoint cadence in 0018.

Control declares the consumer of each Operation topic. Enforcement keeps its
transactional Outbox row, pending query, redelivery, and observed enforcement
receipts. Synchronous commands keep their Operation receipt when callers use
an operation ID. They no longer emit Outbox rows. Central publication reads
the saved revision or seal and submits it explicitly through the Central
adapter. Its retry, revision, and settlement contracts are unchanged.

Checkpoint intake keeps the Project lock, Project version increments, batch
prefix commit, and atomic ledger write. The project-scoped Usage Generation
and canonical sequence identify a Usage Sequence. It holds the checkpoint
digest and original quantity and disposition, which together with its identity
reproduce the exact acceptance response. A matching digest returns the saved
result. A different digest conflicts. Quarantine retains its operator audit
receipt and uses it to replay its zero-quantity result. Terminal ledger rows
and source high water remain in Control custody.

The post-model migration copies the original result from legacy Operations in
bounded transactions. Older workers can still commit during migration. A retry
can read one of those legacy results when its Usage Sequence lacks the copied
result. Maintenance verifies or copies the committed receipt before a legacy
checkpoint Operation can be deleted. Unexpected or unmatched Operations remain
in custody.

Run `jetbridge_control.metering.retention.run` from a dedicated Control bench
execution or operator scheduler. It uses the Outbox delivery/topic index and
primary-key deletes. The default cutoff covers all ages for the explicit
no-delivery topic list. Supply a site-local `created_before` value for an age
cutoff. It commits each bounded batch and stops starting batches at its time
budget. A site lock excludes a second sweep. Keep the migration and sweep
separate from any physical table rebuild.

Finalized-evidence archival requires the site setting
`jetbridge_finalized_usage_retention`, default off. Production must first have
an approved retention and hold policy and a source of effective finalization
approvals. A seal, elapsed event time, Central upload acknowledgement, or
payment status alone cannot start the timer. Under an approved policy, prepare
the ledger index with
`jetbridge_control.metering.finalized_retention.prepare_index`. An authorized
operator records the period, effective finalization time in site time, and
approval reference in Usage Finalization. Set its hold before running
retention if that period is subject to a hold.

After 90 days, maintenance can move eligible ledger and sequence detail
covered by finalization to Usage Evidence Archive. The archive preserves the
original evidence and exact replay. The live ledger retains source high water,
terminal retirement rows, and evidence received after the effective
finalization. It keeps unfinalized periods, revisions, seals, quarantine
receipts, and settlement and correction audit records. The archive remains
in the Control database and has no independent deletion policy.
