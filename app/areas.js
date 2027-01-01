import { list, routes } from "./data";
/*
 * The pages for people who search for a place ("resorts in Kovalam"). Only what is true: no villa stands in Mahabalipuram or
 * Muttukadu, so those two pages say "near". Distances and minutes are by road, measured on the map on 2027-01-01.
 * `villas` are the villas of the page, `houses` shows each of them as large as on the home page, `film` is behind the title.
 */
const kovalam = ["sky-heaven", "vnct-28", "vnct-35", "moon-view-resorts"];
const nemmeli = ["white-villa", "chess-villa", "anu-garden"];
const couples =
  "In Kovalam couples can also book a single room for the day. The hours and the price are on the page of each villa.";
export const areas = [
  {
    slug: "resorts-in-ecr-chennai",
    place: "ECR Chennai",
    title: "Resorts in ECR Chennai",
    villas: list.map((v) => v.slug),
    film: "anu-garden",
    lead: "Seven villas and beach stays on the East Coast Road, in Kovalam and Nemmeli.",
    parts: [
      [
        "Where you stay",
        "The East Coast Road, ECR for short, runs from Chennai south along the sea to Mahabalipuram and on to Puducherry.",
        "Four of our villas are in Kovalam, about 24 km south of Thiruvanmiyur. White Villa, Chess Villa and Anu Garden are further south, in Nemmeli and Vadanemmeli.",
      ],
      [
        "Swimming pools",
        "Every villa has pool access. At Sky Heaven the pool is on the roof.",
        "White Villa, Chess Villa and Anu Garden each have a pool for adults and one for children.",
      ],
      [
        "Two ways to book",
        "Take an entire villa for the night: for a weekend with the family, or for a group of friends.",
        couples,
      ],
    ],
    questions: [
      [
        "Which villa is right for a family?",
        "White Villa, Chess Villa and Anu Garden have a separate pool for children. Sky Heaven has the most bedrooms in one house: four.",
      ],
      [
        "Are couples and groups of friends welcome?",
        "Yes. Couples, families and bachelors are welcome at every villa.",
      ],
      [
        "Is there a one day resort on ECR?",
        "Yes. Sky Heaven, VNCT Villa 28, Row Villa 35 and Moon View Resorts have couple rooms that you book for one day, without a night.",
      ],
      [
        "Can we celebrate a birthday at a villa?",
        "Please call us before you book and tell us your plans. We will tell you what is possible at the villa.",
      ],
      [
        "How do I book online?",
        "Choose a villa and your dates. You see the free dates and the full price first, and pay the advance or the full amount online.",
      ],
    ],
  },
  {
    slug: "resorts-in-kovalam",
    place: "Kovalam",
    title: "Resorts in Kovalam",
    villas: kovalam,
    houses: true,
    film: "sky-heaven",
    lead: "Four villas with pool access in Kovalam on ECR, south of Chennai. Book an entire villa or a couple room.",
    parts: [
      [
        "Kovalam Beach",
        "Kovalam, also written Covelong, is a fishing village with a long beach on the East Coast Road, about 24 km south of Thiruvanmiyur.",
        "Sky Heaven, VNCT Villa 28 and Row Villa 35 stand together, about 1 km from the beach.",
      ],
      [
        "The villas",
        "Sky Heaven has four bedrooms and a pool on the roof.",
        "VNCT Villa 28, Row Villa 35 and Moon View Resorts have three bedrooms each, a kitchen and pool access.",
      ],
      [
        "For a day or a night",
        "An entire villa is booked by the night. A couple room is booked for the day.",
        "Wi-Fi and car parking are there at all four villas.",
      ],
    ],
    questions: [
      [
        "Is this the Kovalam near Chennai?",
        "Yes. This is Kovalam on the East Coast Road in Tamil Nadu, not the beach town of the same name in Kerala.",
      ],
      [
        "Do you have a hotel in Kovalam?",
        "We have villas, not a hotel. You get the whole house with its kitchen, or one bedroom for the day.",
      ],
      [
        "Which villa in Kovalam has a rooftop pool?",
        "Sky Heaven. The pool is on the roof and looks out over open fields.",
      ],
      [
        "Can a couple book only one room?",
        "Yes. All four villas in Kovalam have couple rooms for the day.",
      ],
    ],
  },
  {
    slug: "villas-in-nemmeli",
    place: "Nemmeli",
    title: "Villas in Nemmeli",
    villas: nemmeli,
    houses: true,
    film: "white-villa",
    lead: "Three villas with their own pool in Nemmeli and Vadanemmeli on ECR, for families and groups.",
    parts: [
      [
        "On the coast road",
        "Nemmeli lies on the East Coast Road between Kovalam and Mahabalipuram.",
        "White Villa and Chess Villa are in Nemmeli. Anu Garden is close by, in Vadanemmeli.",
      ],
      [
        "Your own villa",
        "You book the entire villa, not a single room. Each one has a pool for adults, a pool for children and a kitchen.",
      ],
      [
        "What is inside",
        "White Villa and Chess Villa have three bedrooms each. Anu Garden has a villa and a cottage with two bedrooms each.",
        "All three are fully air-conditioned and have Wi-Fi and car parking.",
      ],
    ],
    questions: [
      [
        "Which villa has a garden?",
        "Anu Garden. It has coconut palms, thatched shelters, a curved pool and a volleyball court.",
      ],
      [
        "How far is Mahabalipuram from Nemmeli?",
        "The Shore Temple is about 20 minutes away by car.",
      ],
      [
        "How far is Kovalam Beach from Nemmeli?",
        "About 10 km north on the East Coast Road.",
      ],
      [
        "Can I see the price before I book?",
        "Yes. Choose your dates, and you see the full price before you book or pay.",
      ],
    ],
  },
  {
    slug: "resorts-in-mahabalipuram",
    place: "Mahabalipuram",
    title: "Resorts near Mahabalipuram",
    villas: nemmeli,
    film: "chess-villa",
    lead: "Three villas with a pool in Nemmeli on ECR, about 20 minutes by car from the Shore Temple.",
    parts: [
      [
        "How near it is",
        "Our villas are not in Mahabalipuram itself. The nearest three are north of it, in Nemmeli and Vadanemmeli on the East Coast Road.",
      ],
      [
        "What to see",
        "The Shore Temple, the Five Rathas and the great carved rock called Arjuna's Penance are a World Heritage Site.",
        "Tiger Cave is on the same road, before you reach the town.",
      ],
      [
        "And afterwards",
        "See the temples in the morning and swim in the afternoon. Each of the three villas has a pool for adults and a pool for children.",
      ],
    ],
    questions: [
      [
        "Is Mamallapuram the same place as Mahabalipuram?",
        "Yes. Mamallapuram is the official name of the town. Both names are in use.",
      ],
      [
        "Which of your villas is nearest to Mahabalipuram?",
        "White Villa, Chess Villa and Anu Garden. They are close to each other, so choose the house you like best.",
      ],
      ["Is there car parking?", "Yes, at every villa."],
    ],
  },
  {
    slug: "resorts-in-muttukadu",
    place: "Muttukadu",
    title: "Resorts near Muttukadu",
    villas: kovalam,
    film: "moon-view-resorts",
    lead: "Our nearest villas are in Kovalam, the next place south on ECR, about 4 km from the Muttukadu Boat House.",
    parts: [
      [
        "How near it is",
        "Our villas are not in Muttukadu itself. Four of them are in Kovalam, a few minutes further south on the East Coast Road.",
      ],
      [
        "What to see",
        "Take a boat on the backwater at the Muttukadu Boat House.",
        "DakshinaChitra, a museum of old houses and crafts from South India, is also in Muttukadu.",
      ],
      [
        "Where you stay",
        "Sky Heaven has a pool on the roof. VNCT Villa 28, Row Villa 35 and Moon View Resorts have three bedrooms each and pool access.",
      ],
    ],
    questions: [
      [
        "Can we come for the day only?",
        "Yes. All four villas have couple rooms that you book for the day.",
      ],
      [
        "Is the beach near, too?",
        "Yes. Kovalam Beach is about 1 km from Sky Heaven, VNCT Villa 28 and Row Villa 35.",
      ],
      [
        "Can a family book a whole villa?",
        "Yes. Every villa can be booked as a whole by the night.",
      ],
    ],
  },
];
export const pages = [...routes, ...areas.map((a) => a.slug)];
export const areaOf = (path) => areas.find((a) => a.slug === path);
/** What a page gets from here, so that the other pages do not carry these words: its own place, or the place of its villa. */
export function areaFor(path) {
  const own = areaOf(path);
  if (own)
    return {
      ...own,
      others: areas
        .filter((a) => a !== own)
        .map(({ slug, title }) => ({ slug, title })),
    };
  const home = areas.find(
    (a) => a.houses && a.villas.some((slug) => path === "villas/" + slug),
  );
  return home && { slug: home.slug, title: home.title };
}
