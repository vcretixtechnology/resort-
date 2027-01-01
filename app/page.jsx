import Site from "./components/Site";
import { Facts, metadataOf } from "./lib/seo";
export const metadata = metadataOf("");
export default function Home() {
  return (
    <>
      <Facts path="" />
      <Site route="" />
    </>
  );
}
