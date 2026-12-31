import { list, photo } from "../data";
import items from "../gallery.json"; // made by scripts/make_gallery.py
import { api } from "./api";

/** The rooms a photo or video can show, as [key, name]. */
export const places = [
  ["pool", "Swimming pools"],
  ["bedroom", "Bedrooms"],
  ["living", "Living rooms"],
  ["dining", "Dining rooms"],
  ["kitchen", "Kitchens"],
  ["bathroom", "Bathrooms"],
  ["outside", "Gardens"],
  ["terrace", "Terraces"],
  ["stairs", "Stairs"],
  ["films", "Villa films"],
];
const file = (x) => "gallery/" + x.id;
/** Name of a built-in film for `Clip`, or its large or small picture. Added ones have their own addresses. */
export const filmName = (x, small) => file(x) + (small ? "-small" : "");
export const picture = (x, width) =>
  x.own
    ? width > 800
      ? x.own.url
      : x.own.previewUrl || x.own.url
    : photo([file(x)], width);
export const still = (x) =>
  x.own
    ? x.own.previewUrl
    : x.film
      ? `/media/${file(x)}.webp`
      : picture(x, 800);

/** { hidden: ids of built-in items the owner took out, items: what the owner added }. */
export const addedToGallery = (signal) =>
  api("/api/public/gallery", { signal });

const added = (m) => ({
  id: m.id,
  name: m.altText || list.find((v) => v.slug === m.villa)?.name || "",
  villas: [m.villa],
  kinds: m.category ? [m.category] : [],
  w: m.width || 4,
  h: m.height || 3,
  film: m.kind === "VIDEO",
  own: { url: m.url, previewUrl: m.previewUrl },
});
/** All photos and films: the added ones first, then the built-in ones. `hidden` marks those taken out. */
export function wholeGallery(answer) {
  const hidden = new Set(answer?.hidden);
  return [
    ...(answer?.items || []).map(added),
    ...items.map((x) => (hidden.has(x.id) ? { ...x, hidden: true } : x)),
  ];
}
