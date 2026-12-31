// Copies the settings of the backend from backend/.env to Cloudflare, without showing them. Needs `npx wrangler login` once.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const backend = join(import.meta.dirname, "../backend");
// These belong to this computer only: online they come from backend/wrangler.jsonc
const local = [
  "FRONTEND_URL",
  "CORS_ORIGINS",
  "API_DOCS_ENABLED",
  "PORT",
  "DB_POOL_SIZE",
];
const values = Object.fromEntries(
  readFileSync(join(backend, ".env"), "utf8")
    .split(/\r?\n/)
    .map((line) => /^([A-Z0-9_]+)=(.+)$/.exec(line.trim()))
    .filter((x) => x && !local.includes(x[1]))
    .map(([, name, value]) => [name, value.replace(/^(["'])(.*)\1$/, "$2")]),
);
console.log("Copying", Object.keys(values).join(", "));
const { status } = spawnSync("npx --yes wrangler@4.177.0 secret bulk", {
  cwd: backend,
  shell: true,
  input: JSON.stringify(values),
  stdio: ["pipe", "inherit", "inherit"],
});
process.exit(status ?? 1);
