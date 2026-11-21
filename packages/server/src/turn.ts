import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { AuthError, type Grant } from "./auth.js";
import { bootMs } from "./authority/supervisor.js";
import { repoRoot } from "./paths.js";

const credentialLifetimeSeconds = 300;

function processAlive({pid, started}: {pid: number; started: string}) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || typeof started !== "string") return false;
  const stat = readFileSync(`/proc/${pid}/stat`, "ascii");
  const fields = stat.slice(stat.lastIndexOf(") ") + 2).split(" ");
  return fields[0] !== "Z" && fields[0] !== "X" && fields[19] === started;
}

export function turnAuthority() {
  const secretFile = process.env.TURN_SECRET_FILE;
  const healthFile = process.env.TURN_HEALTH_FILE ?? resolve(repoRoot, ".dev/turn-health.json");
  const urls = (process.env.TURN_URLS ?? "turn:127.0.0.1:3478?transport=udp").split(",");
  let generation: string | undefined;
  let failed = false;
  function available() {
    if (!secretFile) return true;
    if (failed) return false;
    try {
      const state = JSON.parse(readFileSync(healthFile, "ascii"));
      const now = bootMs();
      // /proc/uptime floors to a centisecond. Reserve that rounding margin
      // at the stale edge and tolerate it when a heartbeat was just published.
      if (typeof state.generation === "string" && state.generation &&
          Number.isSafeInteger(state.heartbeat) && state.heartbeat <= now + 9 &&
          Number.isSafeInteger(state.deadline) && now + 10 < state.deadline &&
          (generation === undefined || generation === state.generation) &&
          state.processes?.length === 3 && state.processes.every(processAlive)) {
        generation = state.generation;
        return true;
      }
    } catch {
      // Startup, corrupt state and process loss all deny credential issuance.
    }
    if (generation !== undefined) failed = true;
    return false;
  }
  function assertAvailable() {
    if (!available()) throw new AuthError("turn_unavailable", "TURN authority unavailable");
  }
  return {
    available,
    assertAvailable,
    credentials(grant: Grant) {
      if (!secretFile) return [];
      assertAvailable();
      const now = Math.floor(Date.now() / 1000);
      const end = Math.min(grant.exp, now + credentialLifetimeSeconds);
      if (end <= now) throw new AuthError("authority_expired", "TURN credential deadline passed");
      const username = `${end}:${grant.project}:${grant.subject}:${grant.jti}`;
      const secret = readFileSync(secretFile, "utf8").trim();
      return [{urls, username, credential: createHmac("sha1", secret).update(username).digest("base64")}];
    },
  };
}
