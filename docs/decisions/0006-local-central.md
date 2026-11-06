# 0006 — Jetbridge-owned local Central

2026-11-06. Use a separate `central.jetbridge.localhost` site on Jetbridge's
existing control bench: MariaDB 3320, Redis 13320, web 8021, all loopback. The
control site remains `control.localhost` on 8020. No shared FC baseline mutation.

Central develop is pinned to `5b6565674df798e1f509d9a14c79ad30fc94f3fe`
in `.dev/central-src`. Source is unmodified. Its Frappe constraint
`>=16.0.0,<=17.0.0-dev` and Python >=3.14 fit the existing pinned Frappe
`1bb71e74436a8837b861082cd1b0a6e2901b496d` / Python 3.14.7 environment.
The dependency resolver adds six packages without replacing existing packages.

`hooks.py` has no required apps. Installation hooks seed Central-local reference
records and billing constraints. Billing facade, subscription, metering, Team and
Pilot Credential paths import Central/Frappe modules, not Atlas/Cargo/Pilot apps.
The mandatory Python dependencies include Atlas proxy and WireGuard clients at
Central's own pins `abdde5b62bc8ebecbf38c9aa96a72a848c832fc4` and
`74a8796c4cd71ba89aa350d7acbdda190e038bb3`. These are client libraries, not
installed Atlas apps; installing latest Atlas develop would override Central's
explicit compatibility choices. No additional Frappe app was needed.

`scripts/central-local.sh` owns only the new site/web process; stop leaves the
shared Jetbridge control DB/Redis running. Reset drops only this fixed Central
site, then installs, seeds and starts it. No scheduler/worker runs: synthetic
payment-method IDs cannot reach a collection worker. Gateways stay unconfigured.
Seed follows Central's billing test helpers and calls its own subscription facade;
PilotCredential.mint creates a Team-scoped token. Credentials are ignored, 0600.

The opt-in real-call test uses a fresh, dedicated Jetbridge Project and demo on
7882, preserving alpha/beta period availability. Seals persist. Publication is
explicit: no automatic gateway settlement. Both Central modes are tested with
period totals/deltas, exact duplicate retries, and transport response loss after
Central has committed. This qualifies local API behavior, not invoice finality,
financial accuracy, customer enrollment or production metering.
