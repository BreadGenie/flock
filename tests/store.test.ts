import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../packages/server/src/store.js";
test("bootstrap persists identities and secrets; application credential files contain only one project", () => {
  const dir = mkdtempSync(join(tmpdir(), "jetbridge-store-"));
  try {
    const first = openStore(dir);
    const initial = first.secrets;
    for (const project of initial.projects) {
      const file = join(dir, `backend-${project.id}.json`);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), project);
      assert.equal(statSync(file).mode & 0o777, 0o600);
      first.db
        .prepare("INSERT INTO rooms VALUES (?,?)")
        .run(project.id, "shared-name");
    }
    first.db.close();
    const second = openStore(dir);
    assert.deepEqual(second.secrets, initial);
    assert.equal(
      second.db.prepare("SELECT COUNT(*) AS n FROM rooms").get()!.n,
      2,
    );
    for (const project of initial.projects)
      assert.equal(second.authenticate(`Bearer ${project.secret}`), project.id);
    assert.throws(() => second.authenticate("Bearer invalid"));
    second.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
