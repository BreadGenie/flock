import { test } from "node:test";
import assert from "node:assert/strict";
import { mint, verify, scope, AuthError } from "../packages/server/src/auth.js";
test("grant signature, audience, expiry, lifetime and exact scope", () => {
  const token = mint("key", "alpha", "room", "alice");
  const g = verify("key", token);
  assert.equal(g.subject, "alice");
  assert.doesNotThrow(() => scope(g, "alpha", "room"));
  for (const [p, r] of [
    ["beta", "room"],
    ["alpha", "elsewhere"],
  ])
    assert.throws(
      () => scope(g, p, r),
      (e: unknown) => e instanceof AuthError && e.code === "scope_mismatch",
    );
  assert.throws(() => verify("other-key", token));
  assert.throws(() => verify("key", token + "x"));
  assert.throws(() => verify("key", token, g.exp));
  assert.throws(() => mint("key", "alpha", "room", "alice", 301));
  assert.throws(() => mint("key", "alpha", "../room", "alice"));
  assert.throws(() => verify("key", "garbage"));
});

test("a signed token with a different issuer or audience is rejected", async () => {
  const { createHmac } = await import("node:crypto");
  const grant = verify("key", mint("key", "alpha", "room", "alice"));
  for (const claims of [
    { ...grant, aud: "backend" },
    { ...grant, iss: "elsewhere" },
    { ...grant, v: 2 },
  ]) {
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const token =
      body + "." + createHmac("sha256", "key").update(body).digest("base64url");
    assert.throws(() => verify("key", token));
  }
});
