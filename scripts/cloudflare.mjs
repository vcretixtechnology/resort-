// Runs after `next build` and prepares out/ for Cloudflare (npm run build:cloudflare):
// films go into pieces for cloudflare/site.js, and every page only runs the scripts that were in it when it was built.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

const root = join(import.meta.dirname, "..");
const out = join(root, "out");
const PIECE =
  Number(
    /PIECE = (\d+) \* 1024 \* 1024/.exec(
      readFileSync(join(root, "cloudflare/site.js"), "utf8"),
    )[1],
  ) *
  1024 *
  1024;
const files = () =>
  readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => join(x.parentPath, x.name));

const films = {};
for (const file of files().filter((x) => x.endsWith(".mp4"))) {
  const address = "/" + relative(out, file).split(sep).join("/");
  const bytes = readFileSync(file);
  films[address] = [
    bytes.length,
    createHash("sha256").update(bytes).digest("hex").slice(0, 16),
  ];
  const piece = join(out, "films", address);
  mkdirSync(dirname(piece), { recursive: true });
  for (let i = 0; i * PIECE < bytes.length; i++)
    writeFileSync(piece + "." + i, bytes.subarray(i * PIECE, (i + 1) * PIECE));
  rmSync(file);
}
assert(Object.keys(films).length, "No films in out/: run next build first");
writeFileSync(join(root, "cloudflare/films.json"), JSON.stringify(films));

const pages = files().filter((x) => x.endsWith(".html"));
for (const page of pages) {
  const html = readFileSync(page, "utf8");
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>(.*?)<\/script>/gs),
  ]
    .filter(
      ([, attributes]) => !/type="application\/(ld\+)?json"/.test(attributes),
    )
    .map(
      ([, , code]) =>
        `'sha256-${createHash("sha256").update(code).digest("base64")}'`,
    );
  const rule = `script-src 'self' https://*.razorpay.com ${[...new Set(scripts)].join(" ")}`;
  assert(html.includes("<head>"), page + " has no <head>");
  writeFileSync(
    page,
    html.replace(
      "<head>",
      () =>
        `<head><meta http-equiv="Content-Security-Policy" content="${rule}"/>`,
    ),
  );
}

const all = files();
const large = all.filter((x) => statSync(x).size > 25 * 1024 * 1024);
assert.deepEqual(large, [], "Cloudflare takes files up to 25 MB");
assert(all.length < 20000, "Cloudflare takes 20,000 files on the free plan");
console.log(
  `${all.length} files ready: ${pages.length} pages, ${Object.keys(films).length} films in pieces`,
);
