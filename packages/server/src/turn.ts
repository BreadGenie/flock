import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import type { Grant } from "./auth.js";
// Called only after join admission. Expiry is the control-authorized grant expiry.
export function turnCredentials(grant: Grant) {
  if (!process.env.TURN_SECRET_FILE) return [];
  const secret = readFileSync(process.env.TURN_SECRET_FILE, "utf8").trim();
  const username = `${grant.exp}:${grant.project}:${grant.subject}:${grant.jti}`;
  return [{
    urls: (process.env.TURN_URLS ?? "turn:127.0.0.1:3478?transport=udp").split(","),
    username,
    credential: createHmac("sha1", secret).update(username).digest("base64"),
  }];
}
