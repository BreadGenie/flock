import { test } from "node:test";
import assert from "node:assert/strict";
import { assertName, scope, AuthError } from "../packages/server/src/auth.js";
test("resource names and exact project/room scope", () => {
  const grant = {project:"alpha",room:"room"};
  assert.doesNotThrow(() => scope(grant,"alpha","room"));
  for (const [p,r] of [["beta","room"],["alpha","elsewhere"]])
    assert.throws(() => scope(grant,p,r), (e: unknown) => e instanceof AuthError && e.code === "scope_mismatch");
  for (const value of [null,"../room","", "x".repeat(81)]) assert.throws(() => assertName(value));
});
