import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
for (const file of ["index.html", "admin.html", "admin.css", "admin.js", "style.css", "logo-override.css", "script.js", "favicon.svg"]) {
  await cp(file, `dist/${file}`);
}
await cp("images", "dist/images", { recursive: true });
console.log("Build Xtreme Cut concluído.");
