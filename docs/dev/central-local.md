# Local Central for Jetbridge

From this repository:

```bash
./scripts/central-local.sh init
./scripts/central-local.sh seed
./scripts/central-local.sh start
./scripts/central-local.sh status
curl --noproxy '*' -H 'Host: central.jetbridge.localhost' http://127.0.0.1:8021/api/method/ping
JETBRIDGE_CENTRAL_LIVE=1 PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 yarn test:browser tests/browser/central-local.spec.ts
```

`stop` stops only the Central web process. `reset` destroys this Central site's
synthetic data, recreates it, seeds and starts it. It does not reset the Jetbridge
ledger. `seed` can be repeated; it rotates the local Pilot token and reuses plans
and subscriptions. `.dev/data/central-local.json` contains credentials; never
commit or print it. Each flow run preserves JSON evidence in `.dev/data/central-flow-*`.

Run the original Phase C live test without exposing the token in shell history:

```bash
NO_PROXY='*' .dev/control-bench/env/bin/python - <<'PY'
import json, os, pytest
c=json.load(open('.dev/data/central-local.json'))
os.environ.update(JETBRIDGE_CENTRAL_LIVE='1', JETBRIDGE_CENTRAL_URL=c['url'],
    JETBRIDGE_CENTRAL_TOKEN=c['token'],
    JETBRIDGE_CENTRAL_SERVICE='Jetbridge Authoritative GB',
    JETBRIDGE_CENTRAL_PERIOD='2026-10', JETBRIDGE_CENTRAL_QUANTITY='0.0000001',
    JETBRIDGE_CENTRAL_SEQUENCE='7')
raise SystemExit(pytest.main(['-v', 'apps/jetbridge_control/jetbridge_control/tests/test_metering_live.py']))
PY
```

The historical month isolates that probe from the current-month real-call test.
No invoice is drafted. New GB and Minutes families use synthetic INR 1 per unit, not an
approved commercial tariff. Legacy Octets fixtures remain historical only. Existing Central constraints apply; its rollups use
Float conversion and database precision, unlike Jetbridge's exact uint64 ledger.

Run `central-local.sh init` again after `control-bench.sh init`, which regenerates
the bench's apps.txt inventory. Normal control start/test/migrate does not remove
Central. Both sites share the existing Python environment; future dependency
changes need another resolution review. The pinned Central clone must remain
clean; the initializer refuses a mismatched or modified checkout.

Batch 2 publishes period-aggregated decimal GB and Participant Connection minutes
from exact integer ledger octets/milliseconds. The synthetic publication fixture
quantizes once per sealed period to Central's nine decimal places; this is not an
approved money-rounding or allowance policy. Central still converts through Float.
Run owned-site numeric HTTP/SQL probes (creates isolated synthetic subscriptions):

```bash
NO_PROXY='*' .dev/control-bench/env/bin/python scripts/central-local-numeric.py
```

Evidence is saved in `.dev/data/batch2-central-numeric.json`. These probes bypass
adapter validation deliberately to capture pinned Central rejection/rollback.
Normal adapter calls reject nonfinite/invalid quantities, quantities crossing the
Float/storage ceiling and sequences outside signed int32 before publication.
Cumulative overflow still requires reconciliation; chunking cannot avoid it.
