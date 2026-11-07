import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const example = "examples/two-person";
const lockPath = `${example}/package-lock.json`;
const lockText = readFileSync(lockPath, "utf8");
const lock = JSON.parse(lockText);
const sdk = lock.packages["node_modules/@jetbridge/sdk-core"];
const tarball = readFileSync(new URL(sdk.resolved.slice(5), new URL("../examples/two-person/", import.meta.url)));
sdk.integrity = "sha512-" + createHash("sha512").update(tarball).digest("base64");

try {
  // The pinned demo dependencies remain locked while npm verifies the fresh
  // local SDK tarball built by this checkout.
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
  execFileSync("npm", ["ci"], { cwd: example, stdio: "inherit" });
} finally {
  writeFileSync(lockPath, lockText);
}

execFileSync("npm", ["run", "build"], { cwd: example, stdio: "inherit" });
