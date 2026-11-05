import { DatabaseSync } from "node:sqlite";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AuthError } from "./auth.js";
export function openStore(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const secretsPath = join(dir, "credentials.json");
  if (!existsSync(secretsPath))
    writeFileSync(
      secretsPath,
      JSON.stringify(
        {
          issuerKey: randomBytes(32).toString("hex"),
          projects: ["alpha", "beta"].map((id) => ({
            id,
            secret: randomBytes(32).toString("hex"),
          })),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  const secrets = JSON.parse(readFileSync(secretsPath, "utf8")) as {
    issuerKey: string;
    projects: { id: string; secret: string }[];
  };
  // Application bootstrap files contain only that project's backend credential.
  for (const project of secrets.projects) {
    writeFileSync(
      join(dir, `backend-${project.id}.json`),
      JSON.stringify(project),
      { mode: 0o600 },
    );
  }
  const db = new DatabaseSync(join(dir, "control.sqlite"));
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS rooms(project TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(project,id), FOREIGN KEY(project) REFERENCES projects(id))",
  );
  for (const p of secrets.projects)
    db.prepare("INSERT OR IGNORE INTO projects VALUES (?)").run(p.id);
  return {
    db,
    secrets,
    authenticate(header: string | undefined) {
      const supplied = Buffer.from(header?.replace(/^Bearer /, "") || "");
      const p = secrets.projects.find((p) => {
        const b = Buffer.from(p.secret);
        return b.length === supplied.length && timingSafeEqual(b, supplied);
      });
      if (!p)
        throw new AuthError(
          "invalid_credentials",
          "Valid backend credentials required",
        );
      return p.id;
    },
  };
}
