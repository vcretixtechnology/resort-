// Makes the website's photos in public/media from the originals in ui/ (see media-sources.json).
// Grainy photos are taken from cleaned/ (clean_photos.py). Existing files are kept: delete one to have it made again. make_clips.py makes the villa films and room clips,
// make_film.py the opening films.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { photo, widths } from "../app/data.js";

const root = join(import.meta.dirname, "..");
const sources = JSON.parse(
  readFileSync(join(import.meta.dirname, "media-sources.json")),
);
const missing = (url) => {
  const dest = join(root, "public", url);
  mkdirSync(dirname(dest), { recursive: true });
  return existsSync(dest) ? null : dest;
};
const work = Object.entries(sources.photos).flatMap(([folder, photos]) =>
  Object.entries(photos).map(([name, file]) => [name, folder + file]),
);
async function photos() {
  for (let next; (next = work.shift());) {
    const [name, file] = next,
      cleaned = join(root, "cleaned", file),
      source = existsSync(cleaned) ? cleaned : join(root, "ui", file);
    for (const width of widths) {
      const dest = missing(photo([name], width));
      if (dest)
        await sharp(source)
          .rotate()
          .resize({ width, withoutEnlargement: true, kernel: "lanczos3" })
          .sharpen({ sigma: 0.6, m1: 0.4, m2: 1.2 })
          .webp({ quality: width > 1600 ? 84 : 88, smartSubsample: true })
          .toFile(dest);
    }
  }
}
await Promise.all([photos(), photos(), photos()]);
