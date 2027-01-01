// Checks the finished pages in out/ the way a search engine reads them: every page for guests is in the sitemap and has its
// own title, description, heading and share picture, and every link inside the website leads somewhere. Runs after the build.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dirname, "../out");
const origin = "https://ecrbeachstays.in";
const find = (html, re) => re.exec(html)?.[1];
const pages = readdirSync(out, { recursive: true })
  .filter((x) => x.endsWith(".html") && !/404|_not-found/.test(x))
  .map((x) => "/" + x.replaceAll("\\", "/").replace(/(index)?\.html$/, ""));
const sitemap = readFileSync(join(out, "sitemap.xml"), "utf8");
const listed = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) =>
  url.replace(origin, ""),
);
const seen = new Map();
const wrong = [];
for (const page of pages) {
  const html = readFileSync(
    join(out, page === "/" ? "index.html" : page + ".html"),
    "utf8",
  );
  const say = (x) => wrong.push(page + ": " + x);
  const title = find(html, /<title>(.*?)<\/title>/)?.replace(/&amp;/g, "&");
  const words = find(html, /<meta name="description" content="(.*?)"/);
  const canonical = find(html, /<link rel="canonical" href="(.*?)"/);
  const picture = find(html, /<meta property="og:image" content="(.*?)"/);
  const closed = /<meta name="robots" content="noindex/.test(html);
  const same = canonical?.replace(origin, "") || "/";
  if (closed !== ["/admin", "/account"].includes(page)) say("noindex");
  if (listed.includes(page) === (closed || same !== page)) say("sitemap");
  if (!picture || !existsSync(join(out, picture.replace(origin, ""))))
    say("share picture " + picture);
  if (!html.includes('rel="icon" href="/favicon.ico')) say("icon");
  if (!html.includes('name="google-site-verification"')) say("Google's tag");
  for (const [, href] of html.matchAll(/<a[^>]* href="(\/[^"#?]*)/g))
    if (!pages.includes(href)) say("dead link " + href);
  for (const [, facts] of html.matchAll(/ld\+json">(.*?)<\/script>/g))
    JSON.parse(facts);
  if (closed) continue;
  if (!(title?.length >= 20 && title.length <= 60)) say("title " + title);
  if (!(words?.length >= 50 && words.length <= 160))
    say("description, " + words?.length + " letters");
  if ((html.match(/<h1[ >]/g) || []).length !== 1) say("not one h1");
  for (const x of [title, words]) {
    if (seen.has(x)) say("has the same words as " + seen.get(x));
    seen.set(x, page);
  }
}
for (const page of listed) if (!pages.includes(page)) wrong.push(page + "?");
assert.deepEqual(wrong, []);
console.log(pages.length, "pages,", listed.length, "of them in the sitemap");
