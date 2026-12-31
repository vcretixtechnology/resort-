import Site from "../components/Site";
import { routes, list, brand, origin } from "../data";
export const dynamicParams = false;
export function generateStaticParams() {
  return routes.map((r) => ({ path: r.split("/") }));
}
export async function generateMetadata({ params }) {
  const { path } = await params,
    v = list.find((x) => x.slug === path[1]),
    name =
      {
        about: "about us",
        cancellation: "cancellation policy",
        privacy: "privacy policy",
        terms: "terms and conditions",
      }[path[0]] || path[0],
    title = (v?.name || name[0].toUpperCase() + name.slice(1)) + " | " + brand;
  return {
    title,
    description: v?.story || title,
    robots: { index: !["admin", "account"].includes(path[0]) },
    alternates: {
      canonical: origin ? origin + "/" + path.join("/") : undefined,
    },
    openGraph: { title, type: "website" },
  };
}
export default async function Page({ params }) {
  return <Site route={(await params).path.join("/")} />;
}
