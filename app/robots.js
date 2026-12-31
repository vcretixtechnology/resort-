import { origin } from "./data";
export const dynamic = "force-static";
export default function robots() {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/account"] },
    sitemap: origin ? origin + "/sitemap.xml" : undefined,
  };
}
