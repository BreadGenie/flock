import { repoRoot } from './paths.js';
// Gateway adapter only. Durable policy and identities belong to the control app.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuthError } from "./auth.js";
export function openStore() {
  const dir = process.env.JETBRIDGE_DATA_DIR ?? resolve(repoRoot,'.dev/data');
  const fleet = readFileSync(resolve(dir, 'fleet-secret'), 'utf8').trim();
  return {
    async call<T = any>(method: string, body: unknown, observe?: (timing: {elapsedMs:number;serverTiming:string|null})=>void): Promise<T> {
      const started=performance.now();
      const response = await fetch(`${process.env.CONTROL_URL ?? `http://127.0.0.1:${process.env.CONTROL_PORT ?? 8020}`}/internal/v1/${method}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${fleet}`, 'x-jetbridge-protocol': '1', 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      const result = await response.json();
      observe?.({elapsedMs:performance.now()-started,serverTiming:response.headers.get('server-timing')});
      if(process.env.SCALE_TRACE==='1')console.log('SCALE_CONTROL',JSON.stringify({method,elapsedMs:performance.now()-started,serverTiming:response.headers.get('server-timing'),status:response.status}));
      if (!response.ok) throw new AuthError(result.code, result.message ?? result.code);
      return result as T;
    },
  };
}
