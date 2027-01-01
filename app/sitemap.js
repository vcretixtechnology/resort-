import { pages } from "./areas";
import { list, origin, photo } from "./data";
import { inSitemap } from "./lib/seo";
export const dynamic = "force-static";
/** Every page for guests; the villas with their photos, for the picture search. */
export default function sitemap() {
  return origin
    ? ["", ...pages].filter(inSitemap).map((r) => ({
        url: origin + "/" + r,
        images: list
          .find((v) => r === "villas/" + v.slug)
          ?.photos.map((x) => origin + photo(x, 1600)),
      }))
    : [];
}
