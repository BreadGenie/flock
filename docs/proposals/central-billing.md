# What Jetbridge needs from Central before paid launch

Status: draft proposal for Central's billing owners, 2026-11-06. Checked against Central `develop` `5b65656`. Jetbridge is the FCV2 realtime media service (SFU + TURN + SDKs). Nothing here is a Central change yet; it describes the gap and a minimal shape for closing it.

## Summary

Jetbridge can already meter usage and report it through Central's existing `report_usage` API. That is enough for development and a free beta. It is not enough to invoice customers correctly, because Central can't tell when a period's realtime usage is final, and has nowhere to keep the evidence behind a charge.

We're asking for four additions, all needed only before **paid** launch:

1. Immutable usage revisions and period seals, with a receipt we can query.
2. One readiness gate that every invoice-drafting path checks.
3. Service-only customers: enrollment and invoicing that don't depend on a VM.
4. Corrections and retention that respect the seal.

Jetbridge keeps its own append-only usage ledger as the source of truth. Central stays the owner of prices, customers, invoices and collection.

## What works today

Read from Central `develop` (`central/billing/api/billing_api.py`, `central/billing/revenue/metering.py`):

- `subscribe_service(plan, cluster)` enrolls a Team in a metered service. No VM is required.
- `report_usage(service, quantity, cluster, sequence, period)` with `X-Pilot-Token` auth. Central derives the Team from the credential.
- **Authoritative** families replace the period total, and refuse to lower it.
- **Incremental** families add a delta only when `sequence` advances.

Jetbridge's adapter uses the authoritative mode: one total per service, cluster and month, re-sent unchanged on retry.

We tested this against an unmodified local copy of Central `develop` (`5b65656`). A real two-person call's sealed total reached Central in both reporting modes, and exact duplicate submissions and retries after a lost response didn't double-count.

### Observed behaviour worth knowing

- **Quantities go through Float and are stored as `decimal(21,9)`.** `0.123456789123` was stored as `0.123456789`. Byte counts above 2^53 lose exactness before they're stored.
- **The first incremental report is accepted whatever its sequence**, including a negative one.
- **An authoritative rollup keeps its first sequence forever.** Later reports replace the quantity only (`100/-2` then `120/1` stored `120/-2`). So the sequence can't be used to order authoritative updates.
- **Cluster hints fall back to the global subscription.** Reports for different clusters land in one rollup when the Team has a global subscription.

## The gaps

| Gap | Why it matters for realtime |
| --- | --- |
| No notion of "this period is final" | Late usage (spooled after a crash, a delayed relay counter) can arrive after Central has drafted the invoice. Today the invoice either misses it or is silently changed. |
| No revision order on authoritative totals | Two in-flight publishes can land out of order. The higher one wins, not the newer one, and the stored sequence never advances. |
| Float conversion of quantities | Large byte totals lose exactness before they're stored. Usage needs exact integer storage and decimal rating. |
| An incremental sequence can skip forever | A later delta that lands first permanently skips an earlier one. That's lost revenue, or a dispute. |
| No receipt to query | After a timeout we can't ask "did you record revision 7?" We can only resend and hope. |
| No realtime breakdown | `report_usage` has no project, media session, direct/TURN leg or tariff segment. A customer can't see why they were charged. |
| Readiness isn't checked on every path | Monthly, manual, subscription, reissue and document-insertion paths each draft invoices on their own. |
| No retention rule anchored to finalization | We need detailed usage evidence kept long enough for disputes, then minimized. Today nothing anchors that timer. |

## Proposed minimal shape

Names are illustrative.

**1. Revisions and seals.** A new revisioned reporting mode, alongside the existing ones:

- `POST usage-revision`: service, Team, UTC period, revision number, integer quantities per receiver key (meter, project, leg, tariff segment), payload digest. Central stores each revision immutably; a higher revision supersedes. Same revision with the same digest is a no-op; with a different digest it's rejected.
- `POST usage-seal`: freezes one revision as the period's final figure. Usage after the seal can only arrive as an explicit correction.
- `GET usage-receipt`: returns what Central accepted for a revision or seal, so a producer can resolve an unknown outcome without resending.

Quantities travel as integer strings (bytes, milliseconds). Central converts to billable units and money with exact decimal arithmetic. The producer never sends a price.

**2. One readiness gate.** Before any path drafts an invoice for a Team's period, every expected service must be sealed, or explicitly report zero usage. If one isn't ready, the invoice waits and retries. After a deadline it becomes an alert, not a guessed invoice. The invoice keeps an immutable snapshot of the seals and rating inputs it used.

**3. Service-only customers.** A Team can enroll in, be billed for, and see invoices for a service with no VM or server. Realtime projects map to the Team through a binding that keeps its history, so past usage stays with the customer who owned the project at the time.

**4. Corrections and retention.** Changes after a seal are correction records (credit, refund or reissue), never edits. Detailed usage evidence is kept for a retention period counted from the invoice's effective finalization, then minimized. The period and rules need approval from whoever owns Central's financial records policy.

## What doesn't need to change

- Existing callers keep their current reporting modes.
- Payment providers, checkout and collection stay as they are.
- Central doesn't need media sessions or any realtime-specific internals beyond the receiver key.

## Decisions needed from Central's side

1. Who owns this work in Central, and can it land before Jetbridge's paid launch?
2. Approval of the money rounding and shared-allowance rules (one allowance applied once across projects and tariff segments).
3. The financial evidence retention period and its legal or tax basis.
4. Whether the revisioned mode should be general to all metered services, or realtime-only to start.

## References in the Jetbridge repo

- `docs/decisions/0005-phase-c-metering.md`: current adapter and proposals.
- `docs/research/central-readiness-retention-design.md`: detailed field ownership, records and qualification tests.
- `docs/central-local-evidence.md`: results against a local copy of Central `develop` `5b65656`.
- `docs/decisions/0006-local-central.md`: how the local Central copy is set up.
