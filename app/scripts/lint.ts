/*
 * Project lint: the rules in `lintRules.ts` over the app's sources.
 * Run by `mise run lint` (part of `mise run check`) and in CI.
 *
 *   bun scripts/lint.ts
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Glob } from "bun";
import { iconButtonsWithoutTitle, rawLayerIndex, unusedDependencies, type Problem } from "./lintRules";

const app = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(app, path), "utf8");
const scan = (pattern: string) =>
  [...new Glob(pattern).scanSync(app)].map((p) => p.replaceAll("\\", "/")).filter((p) => !p.endsWith("bindings.ts"));

const problems: Problem[] = [];

for (const file of scan("src/**/*.svelte")) problems.push(...iconButtonsWithoutTitle(file, read(file)));

for (const file of scan("src/**/*.{ts,svelte}")) {
  // contentManager owns the index and clamps it.
  if (file.endsWith("state/contentManager.svelte.ts") || file.endsWith(".test.ts")) continue;
  problems.push(...rawLayerIndex(file, read(file)));
}

const pkg = JSON.parse(read("package.json"));
const sources = [
  ...scan("src/**/*.{ts,svelte,css,html}"),
  ...scan("scripts/**/*.ts"),
  "vite.config.ts",
  "vitest.config.ts",
].map(read);
for (const name of unusedDependencies(pkg, sources))
  problems.push({ file: "package.json", line: 0, message: `"${name}" is imported nowhere; remove it (bun remove ${name})` });

for (const p of problems) console.log(`${relative(app, join(app, p.file))}${p.line ? `:${p.line}` : ""}: ${p.message}`);
if (problems.length) {
  console.log(`\n${problems.length} problem${problems.length === 1 ? "" : "s"}.`);
  process.exit(1);
}
console.log("Project lint: no problems.");
