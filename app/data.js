export const brand = "ECR Beach Stays";
/** The rule of the owner (2026-12-31), in the same words everywhere. */
export const cancelling =
  "To cancel a booking, please contact the owner by phone or WhatsApp. Cancelled bookings are not refunded.";
export const contact = {
  phone: "+91 97899 40301",
  whatsapp: "+91 97899 40301", // the main number: messages of the contact form go here
  secondPhone: "+91 73050 82136",
  secondWhatsapp: "+91 73050 82136",
  instagram: "https://www.instagram.com/ecr__beachstays.in",
};
/** A point on Google Maps; on a phone the link opens the app. The owner gave the points on 2026-12-31. */
const pin = (point) =>
  "https://www.google.com/maps/search/?api=1&query=" +
  encodeURIComponent(point);
// Sky Heaven and the houses 28 and 35 stand at the same place
const together = {
  place: "Kovalam",
  map: pin("12.781968116760254,80.24883270263672"),
};
/*
 * Photos are [name, caption]; the first one is the front of the house. Every villa has its own looping film
 * (media/<slug>/film.mp4), and `rooms` are the looping clips on its page, [name, caption, part to show]. The files are
 * made from the originals by scripts/prepare-media.mjs (photos) and scripts/make_clips.py (films and clips).
 * `also` is another name that guests know and search for. `place` and `map` say where the house is, and `bedrooms` are the gallery photos of Bedroom 1, 2, 3 …, for the villas that let single rooms.
 */
const vnct = (name, number, also, outside, ...rooms) => ({
  name,
  also,
  slug: "vnct-" + number,
  ...together,
  // The inside photos show both VNCT houses; the outside photos show the house number on the gate
  photos: [
    ...outside,
    ["vnct/navy-room", "Navy bedroom"],
    ["vnct/kitchen", "Kitchen"],
    ...(number === 28 ? [["vnct/red-room", "Red bedroom"]] : []),
    ["vnct/brown-room", "Brown bedroom"],
    ["vnct/stairs", "Staircase"],
    ["vnct/bathroom", "Bathroom"],
  ],
  rooms: [
    ["vnct/navy-room", "Navy bedroom", "bottom"],
    ["vnct/red-room", "Red bedroom"],
    ["vnct/brown-room", "Brown bedroom"],
    ["vnct/kitchen", "Kitchen"],
    ["vnct/bathroom", "Bathroom"],
    ["vnct/stairs", "Staircase"],
    ...rooms,
  ],
  bedrooms: [
    ["vnct/7576", "vnct/7577", "vnct/7578"],
    ["vnct/7591", "vnct/7592", "vnct/7593"],
    ["vnct/7581", "vnct/7582", "vnct/7583"],
  ],
  features: ["Bedrooms", "Kitchen", "Balcony", "Pool access"],
  story:
    number === 28
      ? "28 Beach Boulevard. A timber-clad upper floor and a glass balcony look over the entrance court."
      : "35 Beach Boulevard. Warm timber, grey stone and a glass balcony above the front door.",
});
export const list = [
  {
    name: "White Villa",
    slug: "white-villa",
    place: "Nemmeli",
    map: pin("12.71396,80.219196"),
    photos: [
      ["white-villa/front", "The villa from the gate"],
      ["white-villa/pool", "Pool and palms"],
      ["white-villa/courtyard", "Palm courtyard"],
      ["white-villa/deck", "Pool and chequered deck"],
      ["white-villa/pool-view", "The villa from the pool"],
      ["white-villa/blue-room", "Blue bedroom"],
      ["white-villa/terrace-room", "Terrace bedroom"],
      ["white-villa/living", "Living area"],
      ["white-villa/terrace", "Covered terrace"],
      ["white-villa/stairs", "Stairs to the terrace"],
    ],
    rooms: [
      ["white-villa/terrace-room", "Terrace bedroom"],
      ["white-villa/blue-room", "Blue bedroom"],
      ["white-villa/floral-room", "Floral bedroom"],
      ["white-villa/kitchen", "Kitchen"],
      ["white-villa/bathroom", "Bathroom"],
      ["white-villa/living", "Living area"],
      ["white-villa/pool", "Swimming pool"],
      ["white-villa/waterfall", "Waterfall in the pool"],
      ["white-villa/terrace", "Covered terrace"],
    ],
    features: ["Swimming pool", "Palm courtyard", "Terrace bedroom", "Kitchen"],
    story:
      "Red stairs climb a whitewashed wall, palms shade the courtyard, and water falls into a blue-tiled pool.",
  },
  {
    name: "Anu Garden",
    slug: "anu-garden",
    place: "Vadanemmeli",
    map: pin("12.713233947753906,80.22389221191406"),
    photos: [
      ["anu-garden/front", "The open gate"],
      ["anu-garden/pool", "The pool at sunset"],
      ["anu-garden/palms", "Garden and palms"],
      ["anu-garden/house", "The garden house"],
      ["anu-garden/pavilion", "Tiled pavilion beside the pool"],
      ["anu-garden/veranda", "Cottage with carved pillars"],
      ["anu-garden/patio", "Poolside table"],
      ["anu-garden/room", "Bedroom"],
      ["anu-garden/shelter", "Thatched shelter"],
    ],
    rooms: [
      ["anu-garden/suite", "Large bedroom with sofa"],
      ["anu-garden/blue-room", "Blue bedroom"],
      ["anu-garden/balcony-room", "Bedroom with balcony"],
      ["anu-garden/kitchen", "Kitchen"],
      ["anu-garden/bathroom", "Bathroom"],
      ["anu-garden/balcony", "Balcony"],
      ["anu-garden/pool", "Swimming pool"],
      ["anu-garden/garden", "Garden and palms"],
    ],
    features: ["Swimming pool", "Garden", "Poolside pavilion"],
    story:
      "Blue gates open to a garden of coconut palms and thatched shelters, with a curved pool under the trees.",
  },
  {
    name: "Chess Villa",
    slug: "chess-villa",
    place: "Nemmeli",
    map: pin("12.7124722,80.2185833"),
    photos: [
      ["chess-villa/front", "The front of the villa"],
      ["chess-villa/pool", "Pool and pavilion"],
      ["chess-villa/patio", "Chequered patio"],
      ["chess-villa/balcony", "Balcony with patterned tiles"],
      ["chess-villa/sunset", "Sunset from the terrace"],
      ["chess-villa/living", "Living room"],
      ["chess-villa/gold-room", "Gold bedroom"],
      ["chess-villa/red-room", "Red bedroom"],
      ["chess-villa/terrace", "Open terrace"],
    ],
    rooms: [
      ["chess-villa/gold-room", "Gold bedroom"],
      ["chess-villa/red-room", "Red bedroom"],
      ["chess-villa/kitchen", "Kitchen"],
      ["chess-villa/bathroom", "Bathroom"],
      ["chess-villa/living", "Living room"],
      ["chess-villa/patio", "Chequered patio"],
      ["chess-villa/pool", "Swimming pool"],
      ["chess-villa/balcony", "Balcony"],
      ["chess-villa/roof", "Roof terrace"],
    ],
    features: ["Swimming pool", "Chequered patio", "Balcony", "Roof terrace"],
    story:
      "Black and white tiles beside the pool, a red-roofed pavilion, and a roof terrace for the evening sky.",
  },
  {
    // Four bedrooms; one was booked when the pictures were made, so three are shown
    name: "Sky Heaven",
    slug: "sky-heaven",
    ...together,
    photos: [
      ["sky-heaven/front", "The front of the villa"],
      ["sky-heaven/pool", "Rooftop pool"],
      ["sky-heaven/roof", "Roof terrace"],
      ["sky-heaven/skyline", "Pool and skyline"],
      ["sky-heaven/dining", "Dining room"],
      ["sky-heaven/window-room", "Bedroom with wide window"],
      ["sky-heaven/red-room", "Red bedroom"],
      ["sky-heaven/brown-room", "Brown bedroom"],
      ["sky-heaven/living", "Living room"],
      ["sky-heaven/garden-door", "Dining by the garden door"],
    ],
    rooms: [
      ["sky-heaven/window-room", "Bedroom with wide window", "bottom"],
      ["sky-heaven/red-room", "Red bedroom", "bottom"],
      ["sky-heaven/brown-room", "Brown bedroom"],
      ["sky-heaven/games", "Games corner", "bottom"],
      ["sky-heaven/kitchen", "From the living room to the kitchen"],
      ["sky-heaven/bathroom", "Bathroom"],
      ["sky-heaven/dining", "Dining room"],
      ["sky-heaven/pool", "Rooftop pool"],
      ["sky-heaven/roof", "Roof terrace"],
    ],
    bedrooms: [
      ["sky-heaven/7473", "sky-heaven/7465", "sky-heaven/7466"],
      ["sky-heaven/7434", "sky-heaven/7436", "sky-heaven/7439"],
      ["sky-heaven/7483", "sky-heaven/7482", "sky-heaven/7481"],
      ["sky-heaven/7478", "sky-heaven/7479"],
    ],
    // The one without own pictures: it shows Bedroom 3 from its other side, on the owner's wish
    similar: 4,
    features: ["Rooftop pool", "Roof terrace", "Four bedrooms", "Dining room"],
    story:
      "Grey stone and timber at the gate, and a pool on the roof that looks out over open fields.",
  },
  vnct("VNCT Villa 28", 28, "VN City 28", [
    ["vnct-28/front", "The entrance of house 28"],
  ]),
  vnct(
    "Row Villa 35",
    35,
    "Row View",
    [
      ["vnct-35/front", "The gate of house 35"],
      ["vnct-35/balcony", "Glass balcony"],
      ["vnct/red-room", "Red bedroom"],
    ],
    ["vnct-35/balcony", "Glass balcony"],
  ),
  {
    name: "Moon View Resorts",
    slug: "moon-view-resorts",
    place: "Kovalam",
    // Its own entry on Google Maps, "Moon View Beach Resort"
    map: "https://www.google.com/maps/place/Moon+View+Beach+Resort/data=!4m2!3m1!1s0x3a5251d6ae10b791:0x52f5e1d858a1410a",
    photos: [
      ["moon-view-resorts/front", "House and balcony"],
      ["moon-view-resorts/pool", "Pool and palms"],
      ["moon-view-resorts/night", "The pool at night"],
      ["moon-view-resorts/water", "Water and courtyard"],
      ["moon-view-resorts/living", "Living room"],
      ["moon-view-resorts/blue-room", "Bedroom with blue curtains"],
      ["moon-view-resorts/green-room", "Bedroom with carved headboard"],
      ["moon-view-resorts/sofa-room", "Bedroom with sofa"],
      ["moon-view-resorts/dining", "Dining table"],
    ],
    rooms: [
      ["moon-view-resorts/green-room", "Bedroom with carved headboard"],
      ["moon-view-resorts/blue-room", "Bedroom with blue curtains"],
      ["moon-view-resorts/sofa-room", "Bedroom with sofa"],
      ["moon-view-resorts/kitchen", "Kitchen"],
      ["moon-view-resorts/bathroom", "Bathroom"],
      ["moon-view-resorts/living", "Living room"],
      ["moon-view-resorts/dining", "Dining table"],
      ["moon-view-resorts/pool", "Swimming pool"],
      ["moon-view-resorts/pool-side", "Along the pool"],
    ],
    bedrooms: [
      [
        "moon-view-resorts/7618",
        "moon-view-resorts/7620",
        "moon-view-resorts/7621",
      ],
      [
        "moon-view-resorts/7610",
        "moon-view-resorts/7609",
        "moon-view-resorts/7611",
      ],
      ["moon-view-resorts/7633", "moon-view-resorts/7635"],
    ],
    features: ["Swimming pool", "Living room", "Balcony", "Dining area"],
    story:
      "A long stretch of blue water beside a white house with deep, shaded balconies.",
  },
];
export const widths = [800, 1600, 2400];
export const photo = ([name], w = 800) => `/media/${name}-${w}.webp`;
export const clip = (name, type = "mp4") => `/media/${name}.${type}`;
export const film = (villa) => villa.slug + "/film";
export const wideFilm = (villa) => villa.slug + "/film-wide";
export const origin = process.env.NEXT_PUBLIC_SITE_URL;
export const routes = [
  "villas",
  "gallery",
  "about",
  "contact",
  "terms",
  "privacy",
  "cancellation",
  "account",
  "admin",
  "booking",
  ...list.map((v) => "villas/" + v.slug),
];
