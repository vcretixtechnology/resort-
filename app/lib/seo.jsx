// What search engines and shared links read about every page. Only the pages in app/ use this, so guests never download it.
import { areaOf } from "../areas";
import { brand, contact, list, origin, photo } from "../data";

const at = (path) => (origin || "") + "/" + path;
/** [title, description] of every page. About 60 and 155 letters are shown in the results of Google. */
const pages = {
  "": [
    "ECR Beach Stays | Villas and Resorts in ECR Chennai",
    "Book a villa or beach stay on ECR Chennai. Seven villas with pool access in Kovalam and Nemmeli, for families, couples and groups of friends.",
  ],
  villas: [
    "Villas in ECR Chennai with Pool | ECR Beach Stays",
    "Compare seven villas on ECR Chennai: bedrooms, pools, photos and prices. Book an entire villa in Kovalam or Nemmeli online.",
  ],
  gallery: [
    "Photos of our Villas on ECR Chennai | ECR Beach Stays",
    "Photos and films of our villas on ECR Chennai: pools, bedrooms, gardens and terraces in Kovalam and Nemmeli.",
  ],
  about: [
    "About Us | ECR Beach Stays, Chennai",
    "ECR Beach Stays is run by Mohamed Wasim. For seven years he has looked after the villas in ECR, Kovalam and Nemmeli and their guests.",
  ],
  contact: [
    "Contact and Villa Booking | ECR Beach Stays, Chennai",
    `Call or WhatsApp ${contact.phone} to book a villa in ECR, Kovalam or Nemmeli, or send your query to ECR Beach Stays online.`,
  ],
  terms: [
    "Terms and Conditions | ECR Beach Stays",
    "The terms for booking a villa or a couple room with ECR Beach Stays: booking, payment, your stay and cancellation.",
  ],
  privacy: [
    "Privacy Policy | ECR Beach Stays",
    "Which data ECR Beach Stays collects when you book a villa or send a query, and what we use it for.",
  ],
  cancellation: [
    "Cancellation Policy | ECR Beach Stays",
    "How to cancel a booking with ECR Beach Stays: contact the owner by phone or WhatsApp.",
  ],
  booking: [
    "Book a Villa on ECR Chennai | ECR Beach Stays",
    "Choose a villa on ECR Chennai and your dates, see the price and book online.",
  ],
  account: ["Track Your Booking | ECR Beach Stays", "Your bookings."],
  admin: ["Admin | ECR Beach Stays", "For the owner."],
  "resorts-in-ecr-chennai": [
    "Resorts in ECR Chennai | Beach Stays and Pool Villas",
    "Looking for resorts in ECR Chennai? Seven villas with pool access in Kovalam and Nemmeli, for a family weekend, a couple or a group. See photos and prices.",
  ],
  "resorts-in-kovalam": [
    "Resorts in Kovalam, Chennai | Villas near the Beach",
    "Four villas in Kovalam on ECR Chennai, three of them about 1 km from the beach. Pool access, one rooftop pool, entire villas and couple rooms for the day.",
  ],
  "villas-in-nemmeli": [
    "Villas in Nemmeli, ECR Chennai | Private Stays with Pool",
    "White Villa, Chess Villa and Anu Garden in Nemmeli on ECR: entire villas with a pool for adults, a pool for children, kitchen and air conditioning.",
  ],
  "resorts-in-mahabalipuram": [
    "Resorts near Mahabalipuram | Pool Villas on ECR",
    "Villas with a pool about 20 minutes by car from the Shore Temple in Mahabalipuram. White Villa, Chess Villa and Anu Garden in Nemmeli on ECR.",
  ],
  "resorts-in-muttukadu": [
    "Resorts near Muttukadu, ECR | Villas in Kovalam",
    "Stay about 4 km from the Muttukadu Boat House: four villas with pool access in Kovalam on ECR Chennai, as a whole or as a couple room for the day.",
  ],
  "villas/white-villa": [
    "White Villa, ECR Chennai | Pool Villa in Nemmeli",
    "Book White Villa in Nemmeli, ECR Chennai: 3 air-conditioned bedrooms, a pool for adults and one for children, kitchen, Wi-Fi and parking. See the price.",
  ],
  "villas/anu-garden": [
    "Anu Garden, ECR Chennai | Garden Villa with Pool",
    "Book Anu Garden on ECR Chennai: a villa and a cottage with 4 bedrooms, pools for adults and children, palms and a volleyball court. See the price.",
  ],
  "villas/chess-villa": [
    "Chess Villa, ECR Chennai | Pool Villa in Nemmeli",
    "Book Chess Villa in Nemmeli, ECR Chennai: 3 air-conditioned bedrooms, pools for adults and children, a chequered patio and a roof terrace. See the price.",
  ],
  "villas/sky-heaven": [
    "Sky Heaven, ECR Chennai | Rooftop Pool Villa in Kovalam",
    "Book Sky Heaven in Kovalam, ECR Chennai: 4 bedrooms and a pool on the roof, about 1 km from the beach. Entire villa or couple room. See the price.",
  ],
  "villas/vnct-28": [
    "VNCT Villa 28 (VN City 28), ECR Chennai | Kovalam Villa",
    "Book VNCT Villa 28, also known as VN City 28, in Kovalam, ECR Chennai: 3 bedrooms, kitchen and pool access. Entire villa or couple room. See the price.",
  ],
  "villas/vnct-35": [
    "Row Villa 35 (Row View), ECR Chennai | Kovalam Villa",
    "Book Row Villa 35, also known as Row View, in Kovalam, ECR Chennai: 3 bedrooms, kitchen and pool access. Entire villa or couple room. See the price.",
  ],
  "villas/moon-view-resorts": [
    "Moon View Resorts, ECR Chennai | Pool Villa in Kovalam",
    "Book Moon View Resorts in Kovalam, ECR Chennai: 3 bedrooms, kitchen, balconies and a long blue pool. Entire villa or couple room. See the price.",
  ],
};
/** The owner's list of searches of 2027-01-01. Google does not read it; a few other search engines do. */
const wanted = {
  "": "Resort booking Chennai, Villa booking Chennai, Online resort booking, Private villa booking, Weekend resort booking, Family resort booking, Luxury villa booking, Affordable resort booking, Resorts near me, Villas near me",
  villas:
    "Villas in ECR Chennai, Private villas near Chennai, Private pool villa Chennai, Beachside villas Chennai, Swimming pool resorts ECR, Luxury weekend stays ECR",
  "resorts-in-ecr-chennai":
    "Resorts in ECR Chennai, Villas in ECR Chennai, Beach resorts in Chennai, Beach stays near ECR, Swimming pool resorts ECR, Couple friendly resorts ECR, Group stay in ECR, Birthday celebration resorts Chennai, One day resort Chennai, Overnight beach stay Chennai, Family weekend getaway Chennai",
  "resorts-in-kovalam":
    "Resorts near Kovalam Chennai, Hotels in Kovalam Chennai, Kovalam resorts, Kovalam beach villas",
  "villas-in-nemmeli":
    "Villas in Nemmeli, Resorts near Nemmeli, Nemmeli private stays",
  "resorts-in-mahabalipuram":
    "Resorts near Mahabalipuram, Beach resorts Mahabalipuram, Mahabalipuram holiday accommodation",
  "resorts-in-muttukadu": "Resorts near Muttukadu, Villas near Muttukadu, ECR",
  "villas/moon-view-resorts":
    "Moon View Resort Chennai, Moon View ECR, Moon View Villa Chennai, Moon View Resort Booking, Moon View Beach Stay, Moon View Family Stay, Moon View Private Villa, Moon View Resort Price, Moon View Weekend Stay, Book Moon View Resort",
  "villas/vnct-28":
    "VN City 28 Chennai, VN City 28 Resort, VN City 28 Villa, VN City 28 Booking, VN City 28 Price, VN City 28 ECR, VN City 28 Family Stay, VN City 28 Weekend Stay, VN City 28 Private Stay, Book VN City 28, VN City Resort Chennai, VN City Resort ECR, VN City Resort Booking, VN City Resort Price, VN City Resort Villa, VN City Family Stay, VN City Weekend Stay, VN City Private Resort, VN City Accommodation, Book VN City Resort",
  "villas/vnct-35":
    "Row View Resort Chennai, Row View ECR, Row View Villa Booking, Row View Resort Price, Row View Family Stay, Row View Weekend Stay, Row View Private Stay, Row View Resort Chennai Booking, Row View Holiday Stay, Book Row View Resort",
  "villas/anu-garden":
    "Anu Garden Resort Chennai, Anu Garden ECR, Anu Garden Villa, Anu Garden Booking, Anu Garden Resort Price, Anu Garden Family Stay, Anu Garden Weekend Stay, Anu Garden Private Villa, Anu Garden Holiday Stay, Book Anu Garden Resort",
  "villas/chess-villa":
    "Chess Villa Chennai, Chess Villa ECR, Chess Villa Resort, Chess Villa Booking, Chess Villa Price, Chess Villa Private Stay, Chess Villa Family Accommodation, Chess Villa Weekend Stay, Chess Villa Holiday Booking, Book Chess Villa",
  "villas/white-villa":
    "White Villa Chennai, White Villa ECR, White Villa Resort, White Villa Booking, White Villa Price, White Villa Private Stay, White Villa Family Stay, White Villa Weekend Booking, White Villa Holiday Stay, Book White Villa Chennai",
  "villas/sky-heaven":
    "Sky Heaven Chennai, Sky Heaven ECR, Sky Heaven Resort, Sky Heaven Villa, Sky Heaven Booking, Sky Heaven Resort Price, Sky Heaven Family Stay, Sky Heaven Weekend Stay, Sky Heaven Private Villa, Book Sky Heaven Chennai",
};
/** Pages that are not for search engines. /booking shows the same as /villas and only opens the booking window. */
const hidden = ["admin", "account"];
export const inSitemap = (path) => ![...hidden, "booking"].includes(path);
const villaOf = (path) => list.find((v) => path === "villas/" + v.slug);

export function metadataOf(path) {
  const [title, description] = pages[path],
    villa = villaOf(path),
    area = areaOf(path),
    name = villa?.slug || area?.film || "home",
    own = path === "booking" ? "villas" : path,
    images = [
      {
        url: at(`share/${name}.jpg`),
        width: 1200,
        height: 630,
        alt: villa ? `${villa.name} in ${villa.place}, ECR Chennai` : title,
      },
    ];
  return {
    title,
    description,
    keywords: wanted[path],
    robots: hidden.includes(path)
      ? { index: false, follow: false }
      : { index: true, follow: true, "max-image-preview": "large" },
    alternates: { canonical: origin ? at(own).replace(/\/$/, "") : undefined },
    openGraph: {
      title,
      description,
      url: origin ? at(own) : undefined,
      siteName: brand,
      locale: "en_IN",
      type: "website",
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

const address = (place) => ({
  "@type": "PostalAddress",
  addressLocality: place,
  addressRegion: "Tamil Nadu",
  addressCountry: "IN",
});
const business = {
  "@type": "Organization",
  "@id": at("#business"),
  name: brand,
  url: at(""),
};
const crumbs = (...way) => ({
  "@type": "BreadcrumbList",
  itemListElement: [["Home", ""], ...way].map(([name, path], i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: at(path),
  })),
});
/** The same facts in the form that Google reads by machine (schema.org). Only what the page itself shows. */
export function factsOf(path) {
  const villa = villaOf(path),
    area = areaOf(path),
    graph = [];
  if (!path)
    graph.push(
      {
        "@type": "WebSite",
        "@id": at("#website"),
        name: brand,
        alternateName: ["ECR Beach Stay", "ecrbeachstays.in"],
        url: at(""),
        publisher: business,
      },
      {
        ...business,
        description: pages[""][1],
        logo: at("icon.png"),
        image: at("share/home.jpg"),
        telephone: contact.phone,
        areaServed: ["ECR Chennai", "Kovalam", "Nemmeli", "Vadanemmeli"],
        sameAs: [contact.instagram],
      },
    );
  if (villa) {
    const [, latitude, longitude] =
      /query=([\d.]+),([\d.]+)/.exec(decodeURIComponent(villa.map)) || [];
    graph.push(
      {
        "@type": "LodgingBusiness",
        "@id": at(path + "#villa"),
        name: villa.name,
        alternateName: villa.also,
        description: villa.story,
        url: at(path),
        image: [
          at(`share/${villa.slug}.jpg`),
          ...villa.photos.slice(0, 5).map((x) => at(photo(x, 1600).slice(1))),
        ],
        telephone: contact.phone,
        address: address(villa.place),
        geo: latitude && {
          "@type": "GeoCoordinates",
          latitude: Number(latitude),
          longitude: Number(longitude),
        },
        hasMap: villa.map,
        amenityFeature: villa.features.map((name) => ({
          "@type": "LocationFeatureSpecification",
          name,
          value: true,
        })),
        parentOrganization: business,
      },
      crumbs(["Villas", "villas"], [villa.name, path]),
    );
  }
  if (area)
    graph.push(
      {
        "@type": "ItemList",
        name: area.title,
        itemListElement: area.villas.map((slug, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: list.find((v) => v.slug === slug).name,
          url: at("villas/" + slug),
        })),
      },
      crumbs([area.title, path]),
    );
  return graph.length && { "@context": "https://schema.org", "@graph": graph };
}
export const Facts = ({ path }) => {
  const facts = factsOf(path);
  return facts ? (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(facts) }}
    />
  ) : null;
};
