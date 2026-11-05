import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
export class AuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export interface Grant {
  v: 1;
  iss: "jetbridge-local";
  aud: "jetbridge-participant";
  project: string;
  room: string;
  subject: string;
  jti: string;
  exp: number;
}
export function assertName(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value))
    throw new AuthError(
      "invalid_request",
      "Expected a 1–80 character resource identity",
    );
}
export function mint(
  key: string,
  project: string,
  room: string,
  subject: string,
  ttl = 300,
): string {
  [project, room, subject].forEach(assertName);
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 300)
    throw new AuthError(
      "invalid_request",
      "Grant lifetime must be 1–300 seconds",
    );
  const payload: Grant = {
    v: 1,
    iss: "jetbridge-local",
    aud: "jetbridge-participant",
    project,
    room,
    subject,
    jti: randomUUID(),
    exp: Math.floor(Date.now() / 1000) + ttl,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}
export function verify(
  key: string,
  token: unknown,
  now = Math.floor(Date.now() / 1000),
): Grant {
  if (typeof token !== "string" || token.length > 4096)
    throw new AuthError("invalid_grant", "Missing or malformed join grant");
  const [body, signature, extra] = token.split(".");
  const expected = createHmac("sha256", key)
    .update(body || "")
    .digest();
  const actual = Buffer.from(signature || "", "base64url");
  if (
    extra !== undefined ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    throw new AuthError("invalid_grant", "Invalid grant signature");
  let g: Grant;
  try {
    g = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    throw new AuthError("invalid_grant", "Malformed grant");
  }
  if (
    g.v !== 1 ||
    g.iss !== "jetbridge-local" ||
    g.aud !== "jetbridge-participant" ||
    !g.jti ||
    !Number.isInteger(g.exp)
  )
    throw new AuthError("invalid_grant", "Invalid grant claims");
  [g.project, g.room, g.subject].forEach(assertName);
  if (g.exp <= now || g.exp > now + 300)
    throw new AuthError(
      "grant_expired",
      "Grant expired or exceeds maximum lifetime",
    );
  return g;
}
export function scope(
  g: Pick<Grant, "project" | "room">,
  project: unknown,
  room: unknown,
) {
  if (g.project !== project || g.room !== room)
    throw new AuthError(
      "scope_mismatch",
      "Grant does not authorize this project/room",
    );
}
