import { randomBytes } from 'node:crypto';
import { writeFileSync, renameSync, rmSync } from 'node:fs';

export function configureOwnedTurn(config, passwordFile, cliPort, lines, cliMaxOutputSessions = 256) {
  const port = Number(cliPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid TURN CLI port');
  const password = randomBytes(24).toString('hex');
  // Both files carry credentials. Replace them with private inodes.
  const writePrivate = (path, contents) => {
    const staged = path+'.'+randomBytes(8).toString('hex')+'.tmp';
    try {
      writeFileSync(staged, contents, {mode:0o600, flag:'wx'});
      renameSync(staged,path);
    } finally {
      rmSync(staged,{force:true});
    }
  };
  writePrivate(passwordFile, password+'\n');
  writePrivate(config, [...lines,
    'cli', 'cli-ip=127.0.0.1', `cli-port=${port}`, `cli-password=${password}`,
    `cli-max-output-sessions=${cliMaxOutputSessions}`, 'max-allocate-lifetime=300',
  ].join('\n')+'\n');
}
