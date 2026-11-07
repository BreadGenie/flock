import {fileURLToPath} from 'node:url';
// src and dist are both directly under packages/server.
export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
