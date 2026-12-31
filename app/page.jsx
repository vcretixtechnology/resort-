import Site from "./components/Site";
import { brand, origin } from "./data";
export const metadata = {
  title: brand,
  description:
    "Seven villas on the East Coast Road, five with a swimming pool. Choose a house and book your dates with ECR Beach Stays.",
  alternates: { canonical: origin },
  openGraph: { title: brand, type: "website" },
};
export default function Home() {
  return <Site route="" />;
}
