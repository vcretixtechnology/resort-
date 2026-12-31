import { origin, routes } from "./data";
export const dynamic = "force-static";
export default function sitemap() {
  return origin
    ? ["", ...routes]
        .filter((r) => !["admin", "account"].includes(r))
        .map((r) => ({ url: origin + "/" + r }))
    : [];
}
