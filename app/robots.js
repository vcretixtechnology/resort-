import { origin } from "./data";
export const dynamic = "force-static";
/** Admin and account say themselves that they are not for search engines (lib/seo.jsx); naming them here would only show them. */
export default function robots() {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: origin ? origin + "/sitemap.xml" : undefined,
  };
}
