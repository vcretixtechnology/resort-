import Site from "../components/Site";
import { Facts, metadataOf } from "../lib/seo";
import { areaFor, pages } from "../areas";
export const dynamicParams = false;
export function generateStaticParams() {
  return pages.map((r) => ({ path: r.split("/") }));
}
export async function generateMetadata({ params }) {
  return metadataOf((await params).path.join("/"));
}
export default async function Page({ params }) {
  const path = (await params).path.join("/");
  return (
    <>
      <Facts path={path} />
      <Site route={path} area={areaFor(path)} />
    </>
  );
}
