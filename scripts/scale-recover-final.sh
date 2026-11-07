#!/usr/bin/env bash
set -euo pipefail
rows=()
for p in 1 3;do
 for n in 100 250 500 1000;do rows+=("docs/scale-batch-2-artifacts/grid-twcc-p${p}-n${n}.log");done
done
rows+=(docs/scale-batch-2-artifacts/storm-twcc-p1-n1000-b100.log)
./scripts/scale-evidence.sh docs/scale-batch-2-artifacts/recovered-twcc-observations-v3.log python3 scripts/scale-final-observations.py "${rows[@]}"
./scripts/scale-evidence.sh docs/scale-batch-2-artifacts/recovered-twcc-summaries-v2.log python3 scripts/summarize-scale-batch2.py "${rows[@]}"
./scripts/scale-evidence.sh docs/scale-batch-2-artifacts/recovered-twcc-resources-v2.log python3 scripts/scale-resource-summary.py "${rows[@]}"
./scripts/scale-evidence.sh docs/scale-batch-2-artifacts/recovered-twcc-senders-v2.log python3 scripts/scale-sender-summary.py "${rows[@]}"
