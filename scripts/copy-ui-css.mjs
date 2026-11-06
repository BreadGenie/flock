import { copyFileSync } from "node:fs";
for (const framework of ["react", "vue"])
  copyFileSync(
    "packages/" + framework + "-ui/src/style.css",
    "packages/" + framework + "-ui/dist/style.css",
  );
