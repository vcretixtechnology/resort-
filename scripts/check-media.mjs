// Checks that every photo and film of the website is there, and counts files in public/ that it does not use.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { clip, film, list, photo, wideFilm, widths } from "../app/data.js";

const gallery = JSON.parse(
  readFileSync(join(import.meta.dirname, "../app/gallery.json")),
);

const root = join(import.meta.dirname, "../public");
const files = new Set();
function check(url) {
  const stat = statSync(join(root, url), { throwIfNoEntry: false });
  assert(stat?.isFile() && stat.size > 0, "Missing or empty file " + url);
  files.add(url);
}
for (const villa of list) {
  for (const x of villa.photos) for (const w of widths) check(photo(x, w));
  for (const name of [
    film(villa),
    wideFilm(villa),
    ...villa.rooms.map((x) => x[0]),
  ])
    for (const type of ["mp4", "webp"]) check(clip(name, type));
}
for (const shape of ["wide", "phone"])
  for (const file of [".mp4", ".webp"]) check("/media/opening-" + shape + file);
check("/media/opening-low.mp4"); // for phones held sideways
for (const x of gallery)
  for (const url of x.film
    ? ["", "-small"].flatMap((s) =>
        ["mp4", "webp"].map((type) => clip("gallery/" + x.id + s, type)),
      )
    : [800, 1600].map((w) => photo(["gallery/" + x.id], w)))
    check(url);
for (const part of ["side", "sun", "sea", "palm", "words-side", "words"])
  check("/brand/" + part + ".svg");
for (const shape of ["wide", "phone"])
  check("/design/beach/" + shape + ".webp");
// Every villa has its shots for the wide film on its page
const films = JSON.parse(
  readFileSync(join(import.meta.dirname, "../app/film.json")),
);
assert.deepEqual(
  Object.keys(films.villas).sort(),
  list.map((v) => v.slug).sort(),
);
const unused = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile())
  .map((x) => "/" + relative(root, join(x.parentPath, x.name)))
  .filter((x) => !files.has(x.split(sep).join("/")));
console.log(files.size, "media paths verified");
if (unused.length)
  console.log(unused.length, "files in public/ are not used by the website");
