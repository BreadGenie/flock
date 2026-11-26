"""Check the failed flood fixture and its queue thresholds against the base."""
import subprocess
from pathlib import Path
base='e3249cb6f29be399a50e1cc5ab1b812acdc8a25f'
path='tests/roster.test.ts'
old=subprocess.check_output(['git','show',base+':'+path],text=True)
new=Path(path).read_text()
marker="test('signaling flood"
assert old[old.index(marker):]==new[new.index(marker):]
print('BASE',base)
print('FLOOD_FIXTURE_UNCHANGED_FROM_BASE',True)
print(new[new.index(marker):])
path='packages/server/src/index.ts'
old=subprocess.check_output(['git','show',base+':'+path],text=True)
new=Path(path).read_text()
for needle in ['if(++queued>64)', 'Buffer.byteLength(encoded)+ws.bufferedAmount>262144']:
 before=next(line.strip() for line in old.splitlines() if needle in line)
 after=next(line.strip() for line in new.splitlines() if needle in line)
 assert before==after
 print('QUEUE_POLICY_UNCHANGED',after)
print('DIAGNOSIS_INFERENCE: 256 separate WebSocket sends do not guarantee more than 64 outstanding handlers in one receive turn; chunking/draining can avoid the close condition. No packet or queue trace was captured for the failing attempt.')
