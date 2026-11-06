import { execFileSync } from "node:child_process";
const run = (cmd, args, cwd = ".") =>
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
for (const name of ["sdk-core", "react", "vue", "react-ui", "vue-ui"])
  run("npm", ["pack", "./packages/" + name, "--pack-destination", "artifacts"]);
for (const framework of ["react", "vue"]) {
  const cwd = "examples/" + framework + "-meeting";
  run(
    "npm",
    [
      "install",
      "--force",
      ...["sdk-core", framework, framework + "-ui"].map(
        (name) => "../../artifacts/jetbridge-" + name + "-0.1.0.tgz",
      ),
    ],
    cwd,
  );
  run("npm", ["ci"], cwd);
  run("npm", ["run", "build"], cwd);
}
run(
  "npm",
  ["install", "--force", "../../artifacts/jetbridge-sdk-core-0.1.0.tgz"],
  "examples/two-person",
);
run("npm", ["run", "build"], "examples/two-person");
