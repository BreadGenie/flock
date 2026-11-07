"""Report wall time from branch creation and all full-sequence gate attempts."""
import datetime,json,re,subprocess
from pathlib import Path
root=Path('docs/scale-batch-3-artifacts')
reflog=subprocess.check_output(['git','reflog','show','--date=iso-strict','--format=%gD%x09%gs','scale/batch-3'],text=True)
creation=next(line for line in reflog.splitlines() if '\tbranch: Created from 0f25058' in line)
start=datetime.datetime.fromisoformat(re.search(r'@\{([^}]+)\}',creation)[1])
end=datetime.datetime.now(datetime.timezone.utc)
attempts=[]
for prefix in ('first-gate-','attempt2-gate-','attempt3-gate-','attempt4-gate-','attempt5-gate-','gate-'):
 exits={}
 for name in ('control','build','packages','node','browser','firefox'):
  path=root/(prefix+name+'.log')
  if path.exists():
   values=re.findall(r'^EXIT=(\d+)$',path.read_text(),re.M)
   exits[name]=int(values[-1]) if values else None
 interrupted=len(exits)<6 or any(value in (130,143,None) for value in exits.values())
 attempts.append(dict(prefix=prefix,exits=exits,interrupted=interrupted))
print('BRANCH_CREATION_REFLOG',creation)
print(json.dumps(dict(branchCreatedUtc=start.isoformat(),observedUtc=end.isoformat(),elapsedSecondsSinceBranchCreation=(end-start).total_seconds(),fullSequenceAttemptsStarted=len(attempts),completedAllSix=sum(not a['interrupted'] for a in attempts),interrupted=sum(a['interrupted'] for a in attempts),attempts=attempts)))
print('Timing is measured wall time since branch creation; total task time is approximately this duration because initial reading preceded branch creation.')
