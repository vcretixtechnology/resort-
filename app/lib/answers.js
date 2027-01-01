// What the chat answers. Prices, free dates and rules are asked from the backend at that moment: the same data the owner
// sees in the admin panel. Nothing is guessed. A question without a sure answer goes to the owner.
import { cancelling, list } from "../data";
import { api, query, siteConfig } from "./api";
import {
  addDays,
  clock,
  date,
  monthName,
  monthStart,
  nightsBetween,
  plural,
  rupees,
  today,
  weekday,
  weekdayDate,
} from "./format";
import {
  extraGuests,
  guestsIncluded,
  inOwnWords,
  nightNames,
  nightOf,
  roomMost,
  siteVilla,
  visitHours,
  weekPrices,
  wholeStay,
} from "./villas";

const OWNER = "Mohamed Wasim";
const get = (path) => api(path, { signal: AbortSignal.timeout(12000) });

// ----- What is asked from the backend. Prices stay good for a minute, free dates are always asked again. -----
const kept = new Map();
function keep(path) {
  const old = kept.get(path);
  if (old && Date.now() - old.at < 60000) return old.data;
  const data = get(path);
  kept.set(path, { at: Date.now(), data });
  data.catch(() => kept.delete(path));
  return data;
}
export const siteWords = () => keep("/api/public/content");
/** Prices, facilities and times of these villas, or of all. A villa the owner has not opened is left out. */
async function every(slugs) {
  const open = await keep("/api/public/properties");
  return Promise.all(
    list
      .filter(
        (v) =>
          (!slugs.length || slugs.includes(v.slug)) &&
          open.some((p) => p.slug === v.slug),
      )
      .map(async (v) => ({
        ...(await keep("/api/public/properties/" + v.slug)),
        name: v.name,
      })),
  );
}

// ----- An answer: words, and what can be pressed below them -----
const say = (text, ...acts) => ({ text, acts });
const ask = (name, text = name) => ({ name, ask: text });
const page = (name, href) => ({ name, href });
const OWNER_LINE = { contact: true };
const unsure = (text, q) =>
  say(text, OWNER_LINE, { name: "Send your query", query: q.asked });
const lines = (...rows) => rows.flat(Infinity).filter(Boolean).join("\n");

// ----- Reading the question -----
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const M =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const TO = "\\s*(?:-|to|till|until|and|&)\\s*";
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const monthOf = (word) => MONTHS.indexOf(word.slice(0, 3)) + 1;

/** "2027-01-05", or nothing when there is no such day. Without a year it is the next one to come. */
function dayOf(d, m, y) {
  const make = (year) => {
    const iso = [year, m, d].map((x) => String(x).padStart(2, "0")).join("-");
    const real = new Date(iso + "T00:00:00Z");
    return !isNaN(real) && real.toISOString().slice(0, 10) === iso ? iso : "";
  };
  if (y) return make(+y < 100 ? 2000 + +y : +y);
  const now = today(),
    year = +now.slice(0, 4),
    first = make(year);
  return first >= now ? first : make(year + 1);
}
const nextWeekday = (n, from) =>
  addDays(from, (n - (weekday(from) || 7) + 7) % 7);

/**
 * "Weekdays", "next weekend", "this week", "in January": several nights instead of one stay.
 * `days` are the nights of the week (1 Monday to 7 Sunday), `first` and `last` the time, `words` how it is said.
 */
function readPeriod(text) {
  const now = today(),
    monday = addDays(now, 1 - (weekday(now) || 7));
  let rest = text,
    first,
    last,
    span = "";
  const take = (pattern, read) => {
    let hit;
    rest = rest.replace(pattern, (...m) => {
      if (hit || read?.(m) === false) return m[0];
      hit = m[0];
      return " ".repeat(m[0].length);
    });
    return hit;
  };
  const week = (n, words) => {
    first = addDays(monday, 7 * n);
    last = addDays(first, 6);
    span = words;
  };
  const weekdays = take(
    /(?:\bon\s+)?\b(?:(?:wee?k|wee)\s?-?da?ys?|work(?:ing)?\s?days?)\b|வார\s?நா[\p{L}\p{M}]*/gu,
  );
  let next = false;
  const weekend = take(
    /\b(next\s+|this\s+|coming\s+|upcoming\s+)?(?:(?:wee?k|wee)(?:\s?-?ends?|ands?|neds?|e?nds?|eends?)|weened)\b|வார\s?இறுதி[\p{L}\p{M}]*/gu,
    (m) => {
      next = /^next/.test(m[1] || "");
    },
  );
  take(/\b(this|next|coming|upcoming)\s+week\b/g, (m) =>
    m[1] === "this" ? week(0, "this week") : week(1, "next week"),
  );
  const month = (start) => {
    first = start;
    last = addDays(monthStart(start, 1), -1);
    span = monthName(start);
  };
  if (!first)
    take(/\b(this|next|coming)\s+month\b/g, (m) =>
      month(monthStart(now, m[1] === "this" ? 0 : 1)),
    );
  // "In January" and "January 2027", but not "5 January" and not "may I ask"
  if (!first)
    take(
      new RegExp(
        `(\\d\\s*(?:of\\s+)?)?\\b((?:in|during|for|of|whole|full|entire|this|next)\\s+)?${M}(?:\\s*(\\d{4})\\b)?(?!\\s*\\d)`,
        "g",
      ),
      (m) => {
        const [, day, before, name, year] = m;
        const alone = !text.replace(m[0], "").replace(/\W/g, "");
        if (day || !(before || year || (alone && name !== "may"))) return false;
        const n = String(monthOf(name)).padStart(2, "0"),
          start = `${year || now.slice(0, 4)}-${n}-01`;
        month(
          !year && start < monthStart(now)
            ? `${+now.slice(0, 4) + 1}-${n}-01`
            : start,
        );
      },
    );
  if (!weekdays && !weekend && !first) return { rest };
  const days =
    !weekdays === !weekend
      ? [1, 2, 3, 4, 5, 6, 7]
      : weekdays
        ? [1, 2, 3, 4]
        : [5, 6, 7];
  const kind =
    weekdays && weekend
      ? "weekdays and weekend"
      : weekdays
        ? "weekdays"
        : weekend
          ? "weekend"
          : "";
  if (!first && kind === "weekend" && !/s$/.test(weekend))
    // On a Sunday "the weekend" is the one to come
    week(next || !weekday(now) ? 1 : 0, "");
  else if (!first) {
    first = now;
    last = addDays(now, kind === "weekdays and weekend" ? 6 : 13);
  }
  const period = {
    days,
    first,
    last,
    kind,
    words: [kind, span].filter(Boolean).join(", "),
  };
  // "Weekdays this week" on a Friday: those of the next week
  if (!nightsOf(period).length && last < addDays(monday, 7)) {
    period.first = addDays(monday, 7);
    period.last = addDays(monday, 13);
  }
  return { rest, period };
}
/** The nights of a period from today on. */
function nightsOf({ days, first, last }) {
  const from = first > today() ? first : today();
  return Array.from({ length: Math.max(nightsBetween(from, last) + 1, 0) })
    .map((_, i) => addDays(from, i))
    .filter((d) => days.includes(weekday(d) || 7));
}
/** The seven nights from today on, for "is it free?" without a date. */
const coming = () => ({
  days: [1, 2, 3, 4, 5, 6, 7],
  first: today(),
  last: addDays(today(), 6),
  kind: "",
  words: "",
});

/** The dates in a question, and the question without them. "Friday" is the next one after `start`. */
function readDates(text, start = today()) {
  const found = [];
  let rest = text
    .replace(/[–—]/g, "-")
    .replace(/(\d)\s?(st|nd|rd|th)\b/g, "$1");
  const take = (pattern, read) => {
    rest = rest.replace(new RegExp(pattern, "g"), (...m) => {
      const at = m.at(-2),
        days = read(m).filter(Boolean);
      if (!days.length) return m[0];
      days.forEach((day, i) => found.push({ at: at + i / 10, day }));
      return " ".repeat(m[0].length);
    });
  };
  take("\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b", (m) => [
    dayOf(m[3], m[2], m[1]),
  ]);
  take("\\b(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})\\b", (m) => [
    dayOf(m[1], m[2], m[3]),
  ]);
  take("\\b(\\d{1,2})/(\\d{1,2})\\b", (m) => [dayOf(m[1], m[2])]);
  // "5 to 7 jan", and "30 to 2 jan" over the end of a month
  take(
    `\\b(\\d{1,2})${TO}(\\d{1,2})\\s*(?:of\\s+)?${M},?(?:\\s*(\\d{4}))?`,
    (m) => {
      const last = dayOf(m[2], monthOf(m[3]), m[4]);
      if (!last) return [];
      if (+m[1] <= +m[2])
        return [last.slice(0, 8) + m[1].padStart(2, "0"), last];
      const before = addDays(last.slice(0, 8) + "01", -1);
      return +m[1] <= +before.slice(8)
        ? [before.slice(0, 8) + m[1].padStart(2, "0"), last]
        : [last];
    },
  );
  // "5 jan 2027" and "5 jan to 7"
  take(
    `\\b(\\d{1,2})\\s*(?:of\\s+)?${M},?(?:\\s*(\\d{4}))?(?:${TO}(\\d{1,2})\\b(?!\\s*(?:${M}|/|people|persons?|guests?|nights?)))?`,
    (m) => {
      const day = dayOf(m[1], monthOf(m[2]), m[3]);
      return day && +m[4] > +m[1]
        ? [day, dayOf(m[4], monthOf(m[2]), day.slice(0, 4))]
        : [day];
    },
  );
  take(
    `${M}\\s*(\\d{1,2})\\b(?:${TO}(\\d{1,2})\\b)?,?(?:\\s*(\\d{4}))?`,
    (m) => {
      const day = dayOf(m[2], monthOf(m[1]), m[4]);
      return day && m[3]
        ? [day, dayOf(m[3], monthOf(m[1]), day.slice(0, 4))]
        : [day];
    },
  );
  const now = today();
  take("\\bday after tom+or+ow\\b", () => [addDays(now, 2)]);
  take("\\b(tom+or+ow|tmrw?|naalai|nalaiku)\\b", () => [addDays(now, 1)]);
  take("\\b(today|tonight|innaiku|inniku)\\b", () => [now]);
  take("\\bchristmas( eve)?\\b", (m) => [dayOf(m[1] ? 24 : 25, 12)]);
  take("\\bnew year'?s?( day)?( eve)?\\b", (m) => [
    m[1] ? dayOf(1, 1) : dayOf(31, 12),
  ]);
  take(
    "\\b(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?\\b",
    (m) => [DAYS.indexOf(m[1].slice(0, 3)) + 1],
  );
  let nights = 0;
  rest = rest.replace(/\b(\d{1,2}|one|two|three)\s*nights?\b/, (m, n) => {
    nights = +n || ["", "one", "two", "three"].indexOf(n);
    return " ";
  });
  // "Friday to Sunday": the Sunday after that Friday
  let last = "";
  const days = found
    .sort((a, b) => a.at - b.at)
    .map(({ day }) => {
      if (typeof day === "number")
        day = nextWeekday(day, last ? addDays(last, 1) : start);
      // "30 dec to 2 jan": the January after that December
      else if (last > day && !/\b\d{4}\b/.test(text))
        day = +day.slice(0, 4) + 1 + day.slice(4);
      return (last = day);
    });
  if (!days.length) return { rest, nights };
  const [from, to] = days;
  return {
    rest,
    dates: { from, to: to > from ? to : addDays(from, nights || 1) },
  };
}

// "Villa 28" is a house, "villa 28 dec" a date, and "villa 28 dec 28" both
const NEXT = `(?!\\s*(?:-|/|to\\b|st\\b|th\\b|people|persons?|guests?|pax|${M}(?!\\s*\\d{1,2}\\b)))`;
const villaNames = [
  ["white-villa", /\bwhite(?:\s*villa|\s*house)?\b/g],
  ["anu-garden", /\banu(?:\s*gardens?)?\b/g],
  // The villa, and not the game
  ["chess-villa", /\bchess\s*(?:villa|house)\b|^\W*(?:and\s+)?chess\W*$/g],
  ["sky-heaven", /\bsky\s*(?:heaven|haven|villa)?\b/g],
  ["moon-view-resorts", /\bmoon\s*(?:view)?(?:\s*(?:resorts?|villa))?\b/g],
  [["vnct-28", "vnct-35"], /\b28\s*(?:and|&|,|or)\s*35\b/g],
  [
    "vnct-28",
    new RegExp(
      "\\b(?:vnct|villa|house)\\s*(?:villa\\s*)?(?:no\\.?\\s*)?28\\b" + NEXT,
      "g",
    ),
  ],
  [
    "vnct-35",
    new RegExp(
      "\\b(?:row|vnct|villa|house)\\s*(?:villa|house)?\\s*(?:no\\.?\\s*)?35\\b" +
        NEXT +
        "|\\brow\\s*(?:villa|house)\\b",
      "g",
    ),
  ],
  [["vnct-28", "vnct-35"], /\bvnct(?:\s*villas?)?\b/g],
];
function readVillas(text) {
  const found = new Set();
  let rest = text;
  for (const [slugs, name] of villaNames)
    rest = rest.replace(name, () => {
      [slugs].flat().forEach((s) => found.add(s));
      return " ";
    });
  return { slugs: list.map((v) => v.slug).filter((s) => found.has(s)), rest };
}
function readGuests(text) {
  const number = (re) => +(text.match(re)?.[1] || 0);
  const adults =
    number(
      /\b(\d{1,3})\s*(?:\+\s*)?(?:people|peoples|persons?|pax|guests?|members?|adults?|friends|heads)\b/,
    ) ||
    number(
      /\b(?:we are|group of|for)\s+(\d{1,3})\b(?!\s*(?:nights?|days?|rooms?|hours?|hrs?|am|pm|:|%|rs))/,
    );
  const children = number(/\b(\d{1,2})\s*(?:kids?|child(?:ren)?)\b/);
  return adults > 0 && adults < 200 ? { adults, children } : null;
}

// ----- Answers -----
const cancel = () =>
  say(
    lines(
      cancelling + " That is also true for the advance.",
      "If you need other dates, open your booking under Track Your Booking and press Ask for a change, or talk to the owner.",
    ),
    OWNER_LINE,
    page("Cancellation policy", "/cancellation"),
    page("Track your booking", "/account"),
  );
const reach = () =>
  say(
    `${OWNER}, the owner, looks after all seven villas. You can call or send a WhatsApp message to both numbers:`,
    OWNER_LINE,
    { name: "Send your query", query: "" },
  );

/** The same words for every villa stand there once. */
function together(villas, words, all = "All villas: ") {
  const groups = new Map();
  for (const p of villas) {
    const text = words(p);
    if (text) groups.set(text, [...(groups.get(text) || []), p.name]);
  }
  return [...groups].map(([text, names]) =>
    names.length === villas.length && names.length > 1
      ? all + text
      : names.join(", ") + ": " + text,
  );
}

async function times(q) {
  const villas = await every(q.slugs);
  return say(
    lines(
      together(
        villas,
        (p) =>
          `check-in from ${clock(p.checkInTime)}, check-out by ${clock(p.checkOutTime)}`,
      ),
      together(
        villas.filter((p) => p.dayPrice != null),
        (p) => "couple room by the day " + visitHours(p),
        "All couple rooms: ",
      ),
      "To come earlier or to stay longer, please ask the owner.",
    ),
    ask("Contact the owner"),
  );
}

async function pay(q) {
  const [villas, config] = await Promise.all([every(q.slugs), siteConfig()]);
  const rooms = villas.filter((p) => p.dayAdvance),
    deposit = /deposit/.test(q.text),
    tax = /gst|\btax/.test(q.text);
  return say(
    lines(
      deposit &&
        together(villas, (p) =>
          p.securityDeposit
            ? "security deposit " + rupees(p.securityDeposit)
            : "no security deposit",
        ),
      tax &&
        together(villas, (p) =>
          +p.taxPercent
            ? `tax ${+p.taxPercent} %`
            : "no tax is added to the price",
        ),
      ((!deposit && !tax) || /advance|pay/.test(q.text)) && [
        together(
          villas,
          (p) => `advance ${p.advancePercent} % for the entire villa`,
        ),
        together(
          rooms,
          (p) => `advance ${rupees(p.dayAdvance)} for each room`,
          "Couple rooms by the day: ",
        ),
        "You can also pay the full amount at once.",
        !config.onlinePayments &&
          "Online payment is not switched on yet. Send your booking request and the owner will tell you how to pay.",
      ],
    ),
    { name: "Free dates", dates: villas.length === 1 ? villas[0].name : "" },
    ask("Contact the owner"),
  );
}

const hasRooms = (p) => p.dayPrice != null;
/** "each extra guest ₹500 a night, up to 20 guests" */
const extraWords = (p) =>
  p.extraAdultPrice > 0 && p.maxGuests > p.baseGuests
    ? `each extra guest ${rupees(p.extraAdultPrice)} a night, up to ${p.maxGuests} guests`
    : "";
const extraRoomWords = (p) =>
  hasRooms(p) && p.extraAdultPrice > 0 && roomMost(p) > p.dayGuests
    ? `each extra guest ${rupees(p.extraAdultPrice)}, up to ${roomMost(p)} guests in a room`
    : "";
async function couple(q) {
  const villas = await every(q.slugs),
    rooms = villas.filter(hasRooms);
  if (!rooms.length)
    return say(
      lines(
        villas.map((p) => p.name + " is let as an entire villa only."),
        "Couple rooms are at " +
          (await every([]))
            .filter(hasRooms)
            .map((p) => p.name)
            .join(", ") +
          ".",
      ),
      ask("Couple rooms", "Couple rooms at all villas"),
    );
  return say(
    lines(
      villas.every((p) =>
        p.amenities.some((x) => /couples? welcome/i.test(x)),
      ) && "Couples are welcome.",
      "Couple room (1BHK) by the day, for 2 guests:",
      rooms.map((p) => `${p.name}: ${rupees(p.dayPrice)}, ${visitHours(p)}`),
      together(
        rooms.filter((p) => p.dayAdvance),
        (p) => `advance ${rupees(p.dayAdvance)} for each room`,
        "In every one of them: ",
      ),
      together(rooms, extraRoomWords, "In every one of them: "),
    ),
    {
      name: "Is a room free?",
      dates: rooms.length === 1 ? rooms[0].name : "",
      room: true,
    },
  );
}

const facilities = [
  ["A pool", /\bpools?\b|swim/, /pool/i],
  ["A kitchen", /kitchen|\bcook/, /kitchen/i],
  ["Wi-Fi", /\bwi-?\s?fi\b|internet/, /wi-?fi/i],
  ["Car parking", /parking|\bpark\b|\bcars?\b/, /parking/i],
  ["Air conditioning", /\bac\b|\ba\/c\b|air.?con/, /air.?condition/i],
  ["A projector", /projector|movie/, /projector/i],
  ["A TV", /\btv\b|television/, /\btv\b/i],
  ["Speakers", /speaker|\bmusic\b/, /speaker/i],
  ["A washing machine", /washing|laundry/, /washing/i],
  ["A fridge", /fridge|refrigerator/, /fridge/i],
  ["CCTV", /cctv|camera/, /cctv/i],
  ["Volleyball", /volley/, /volley/i],
  ["Badminton", /badminton|shuttle/, /badminton/i],
  ["Carrom", /carr?om/, /carrom/i],
  ["Chess", /\bchess\b/, /chess/i],
  ["Bat and ball", /cricket|\bbat\b/, /bat and ball/i],
  ["Games", /\bgames?\b/, /volley|badminton|carrom|chess|bat and ball/i],
  ["A dining area", /dining/, /dining/i],
  ["Bedrooms", /bed\s?rooms?|\b[2-6]\s?bhk\b|\bbeds?\b|how many rooms/, /bed/i],
  ["Bachelors", /bachelor|\bstags?\b/, /bachelor/i],
  ["Families", /famil/, /famil/i],
];
/** What a question asks about: the list above, and every other facility the owner has written down. */
const wanted = (q) => facilities.filter(([, asked]) => asked.test(q.rest));
async function facility(q) {
  const villas = await every(q.slugs);
  const known = wanted(q);
  if (!known.length || /facilit|amenit|features?\b/.test(q.rest)) {
    if (villas.length === 1)
      return say(
        villas[0].name + ": " + villas[0].amenities.join(", ") + ".",
        ask("Price", villas[0].name + " price"),
        ask("Free dates", villas[0].name + " free dates"),
      );
    return say(
      "Which villa do you want to know about?",
      ...villas.map((p) => ask(p.name, p.name + " facilities")),
    );
  }
  return say(
    lines(
      known
        .map(([name, , has]) => {
          const items = (p) =>
              p.amenities.filter((x) => has.test(x)).join(", "),
            without = villas.filter((p) => !items(p));
          return [
            together(villas, items),
            without.length > 0 &&
              `${name}: not in the facility list of ${without.map((p) => p.name).join(", ")}. Please ask the owner to be sure.`,
          ];
        })
        .flat(),
    ),
    ask("Contact the owner"),
  );
}

/** Often asked, but not known here, unless the owner writes it among the facilities of a villa. */
const UNSURE =
  /food|breakfast|lunch|dinner|\bmeals?\b|\bveg\b|non.?veg|\bbbq\b|barbe[cq]ue?|cater|decorat|wedding|marriage|\bpart(?:y|ies)\b|birthday|\bevents?\b|shoot|\bdj\b|alcohol|drink|liquor|beer|smok|hookah|\bpets?\b|\bdogs?\b|\bcats?\b|campfire|bonfire|pick.?up|\bcabs?\b|\btaxi\b|transport|extra (?:bed|mattress)|caretaker|\bchef\b|cleaning|\bid\b|proof|aa?dha+r|passport|jacuzzi|\blift\b|elevator|power|generator|inverter|towels?|room service|\bgym\b|\bspa\b|massage|discount|offers?\b|coupon|visitors?|outsiders?/;
async function unknown(q) {
  const word = q.rest.match(UNSURE)[0].replace(/s$/, "");
  const known = together(await every(q.slugs), (p) =>
    p.amenities.filter((x) => x.toLowerCase().includes(word)).join(", "),
  );
  return known.length
    ? say(lines(known), ask("Contact the owner"))
    : unsure(
        `I have no sure answer about “${word}”, and I do not want to tell you something wrong. Please ask the owner:`,
        q,
      );
}

async function guests(q) {
  const villas = (await every(q.slugs)).filter((p) => p.wholeBookingEnabled),
    n = q.guests ? q.guests.adults + q.guests.children : 0;
  const rooms = villas.filter(hasRooms),
    more = [
      together(villas, extraWords),
      "One guest pays the same price.",
      together(
        rooms,
        (p) =>
          [`${p.dayGuests} guests`, extraRoomWords(p)]
            .filter(Boolean)
            .join(", "),
        "Couple rooms: ",
      ).map((x) => (rooms.length === 1 ? "Couple room, " + x : x)),
    ];
  if (!n)
    return say(
      lines("The entire villa:", together(villas, guestsIncluded), more),
      ask("Price"),
    );
  const fit = together(villas, (p) => {
    const some = nightNames.filter((_, i) => nightOf(p, i + 1).most >= n);
    return some.length === 7
      ? "every night"
      : some.length
        ? some.join(", ") + " night"
        : "";
  });
  return fit.length
    ? say(
        lines(
          `${n} guests fit in the entire villa here:`,
          fit,
          "",
          together(villas, guestsIncluded),
          together(villas, extraWords),
        ),
        ask(
          "Free dates",
          (q.slugs.length === 1 ? villas[0].name + " " : "") +
            `free dates for ${n} guests`,
        ),
      )
    : unsure(
        `${q.slugs.length ? villas.map((p) => p.name).join(", ") + " is" : "Our villas are"} not listed for ${n} guests. The most is ${Math.max(...villas.map((p) => wholeStay(p, []).most))}. Please ask the owner.`,
        q,
      );
}

async function price(q) {
  const villas = await every(q.slugs);
  if (villas.length > 2)
    return say(
      lines(
        "Entire villa, one night:",
        villas
          .filter((p) => p.wholeBookingEnabled)
          .map((p) => {
            const { low, high } = wholeStay(p, []);
            return `${p.name}: ${rupees(low)}${high > low ? " to " + rupees(high) : ""}`;
          }),
        villas.some(hasRooms) && "\nCouple room (1BHK) by the day:",
        villas.filter(hasRooms).map((p) => `${p.name}: ${rupees(p.dayPrice)}`),
        "\nTell me a villa or your dates for the exact price.",
      ),
      { name: "Choose dates", dates: "" },
      ...villas.map((p) => ask(p.name, p.name + " price")),
    );
  return say(
    lines(
      villas
        .map((p, i) => [
          (i ? "\n" : "") + p.name + ", entire villa, one night:",
          ...weekPrices(p).map(
            ([days, n]) => `${days}: ${rupees(n.price)} for ${n.guests} guests`,
          ),
          extraWords(p).replace(/^e/, "E"),
          hasRooms(p) &&
            `Couple room by the day, ${visitHours(p)}: ${rupees(p.dayPrice)}${extraRoomWords(p) && ", " + extraRoomWords(p)}`,
          q.couple && !hasRooms(p) && "It is let as an entire villa only.",
          `Advance: ${p.advancePercent} % for the entire villa${hasRooms(p) && p.dayAdvance ? ", " + rupees(p.dayAdvance) + " for a room" : ""}`,
        ])
        .flat(),
    ),
    ...villas.map((p) => ({
      name: villas.length > 1 ? "Free dates, " + p.name : "Free dates",
      dates: p.name,
    })),
  );
}

const nightList = ({ from, to }) =>
  Array.from({ length: Math.min(nightsBetween(from, to), 60) }, (_, i) =>
    addDays(from, i),
  );
const freeRooms = async (p, day) =>
  (
    await get(
      `/api/public/properties/${p.id}/availability${query({ from: day, to: day })}`,
    )
  )[0]?.dayRoomIds.length || 0;

const short = (day) => date(day).slice(0, -5);
/** "4 Jan to 7 Jan, 11 Jan" */
function spans(days) {
  const groups = [];
  for (const d of days) {
    const last = groups.at(-1);
    if (last && addDays(last.at(-1), 1) === d) last.push(d);
    else groups.push([d]);
  }
  return groups
    .map((g) => short(g[0]) + (g.length > 1 ? " to " + short(g.at(-1)) : ""))
    .join(", ");
}
/** "free on all 8 nights", "not free on 5 Jan", or "free only on 6 Jan" */
function freeWords(days, free, one, no = "not free") {
  const taken = days.filter((d) => !free.includes(d));
  return !taken.length
    ? `free on ${days.length === 1 ? "that" : "all " + days.length} ${days.length === 1 ? one : one + "s"}`
    : !free.length
      ? no + " on any of these " + one + "s"
      : free.length < taken.length
        ? "free only on " + spans(free)
        : no + " on " + spans(taken);
}
/** A price is only named when the backend gave one. */
const sure = (price) => {
  if (price == null) throw new Error("no price");
  return price;
};
const day3 = (d) => weekdayDate(d).slice(0, 3);
const FEW = 3, // so many nights of every villa fit on one line
  EACH = 9; // so many nights of one villa get a line each, with the exact price

/** Weekdays, a weekend, a week or a month: every night as it stands in the booking system. */
async function period(q) {
  const { kind, words } = q.period,
    group = q.guests || { adults: 2, children: 0 },
    n = group.adults + group.children;
  // The backend takes bookings up to 540 days ahead
  const days = nightsOf(q.period).filter((d) => d < addDays(today(), 540));
  if (!days.length)
    return say(
      q.period.last < today()
        ? "That time is over. Please choose a date from today on:"
        : "That time is not open for booking yet. Please choose an earlier date:",
      { dates: "", room: q.couple },
    );
  const all = await every(q.slugs),
    from = days[0],
    to = days.at(-1);
  const title =
    (kind === "weekdays"
      ? "weekdays (Monday to Thursday), "
      : kind === "weekend"
        ? "weekend (Friday, Saturday, Sunday), "
        : kind
          ? "every day of the week, "
          : "") +
    (from === to
      ? weekdayDate(from)
      : `${weekdayDate(from)} to ${weekdayDate(to)}`);
  const calendar = (p) =>
    get(
      `/api/public/properties/${p.id}/availability${query({ from, to, prices: true })}`,
    ).then((rows) => rows.filter((d) => days.includes(d.date)));
  const again = (p) =>
    ask(
      p.name,
      `${p.name}, ${q.couple ? "couple room, " : ""}${words || "free dates"}`,
    );
  const form = (name, p) => ({
    // Asked without a date: the form stands there at once
    ...(words && { name: "Other dates" }),
    dates: name,
    room: p,
  });
  const more = !words && "\nFor other dates, choose them here:";

  if (q.couple) {
    const rooms = all.filter(hasRooms);
    if (!rooms.length) return couple(q);
    const free = await Promise.all(rooms.map(calendar));
    if (rooms.length === 1) {
      const [p] = rooms;
      return say(
        lines(
          `${p.name}, couple room, ${title}:`,
          days.length <= EACH
            ? free[0].map(
                (d) =>
                  `${weekdayDate(d.date)}: ${d.dayRoomIds.length ? plural(d.dayRoomIds.length, "room") + " free" : "no room is free"}`,
              )
            : freeWords(
                days,
                free[0].filter((d) => d.dayRoomIds.length).map((d) => d.date),
                "day",
                "no free room",
              ).replace(/^./, (x) => x.toUpperCase()) + ".",
          `${rupees(p.dayPrice)} a room, ${visitHours(p)}.${p.dayAdvance ? ` Advance ${rupees(p.dayAdvance)} for each room.` : ""}`,
          more,
        ),
        form(p.name, true),
        page("Book " + p.name, "/villas/" + p.slug),
      );
    }
    return say(
      lines(
        `Couple rooms, ${title}:`,
        rooms.map(
          (p, i) =>
            `${p.name}, ${rupees(p.dayPrice)} a room: ` +
            (days.length <= FEW
              ? free[i]
                  .map(
                    (d) =>
                      `${day3(d.date)} ${d.dayRoomIds.length || "none"} free`,
                  )
                  .join(", ")
              : freeWords(
                  days,
                  free[i].filter((d) => d.dayRoomIds.length).map((d) => d.date),
                  "day",
                  "no free room",
                )),
        ),
        more,
      ),
      form("", true),
      ...rooms.map(again),
    );
  }

  const villas = all.filter((p) => p.wholeBookingEnabled);
  const room = (p, day) => nightOf(p, weekday(day) || 7).most,
    included = (p, day) => nightOf(p, weekday(day) || 7).guests;
  /** The price of a free night for this group: extra guests and their tax are added to what the calendar names. */
  const cost = (p, d) =>
    sure(d.price) +
    Math.round(
      extraGuests(p, included(p, d.date), group.adults, group.children).price *
        (1 + (p.taxPercent || 0) / 100),
    );
  // Too many for these nights: the nights that take the group
  if (q.guests && !villas.some((p) => days.some((d) => room(p, d) >= n)))
    return guests(q);
  const forGuests = q.guests ? ` for ${plural(n, "guest")}` : "";

  // Every night with its exact price, the owner's special dates included
  const found = await Promise.all(villas.map(calendar));
  const night = (p, d) =>
    q.guests && room(p, d.date) < n
      ? { no: `only up to ${room(p, d.date)} guests` }
      : d.wholeAvailable
        ? { free: true, price: cost(p, d) }
        : { no: "not free" };
  /** A longer time in one line: "₹10,000 to ₹20,000, not free on 5 Jan" */
  const summary = (p, i) => {
    const fit = found[i].filter((d) => !q.guests || room(p, d.date) >= n),
      free = fit.filter((d) => d.wholeAvailable),
      prices = free.map((d) => cost(p, d)),
      low = Math.min(...prices),
      high = Math.max(...prices);
    if (!fit.length) return `not for ${n} guests on these nights`;
    return (
      (free.length
        ? rupees(low) + (high > low ? " to " + rupees(high) : "") + ", "
        : "") +
      (fit.length < days.length
        ? `${n} guests only on ${spans(fit.map((d) => d.date))}, `
        : "") +
      freeWords(
        fit.map((d) => d.date),
        free.map((d) => d.date),
        "night",
      )
    );
  };
  /** A few nights in one line: "Fri ₹13,000, Sat not free", or only "not free" */
  const each = (p, rows) => {
    const nights = rows.map((d) => night(p, d));
    return nights.every((x) => x.no && x.no === nights[0].no)
      ? nights[0].no
      : rows
          .map(
            (d, i) =>
              `${day3(d.date)} ${nights[i].free ? rupees(nights[i].price) : nights[i].no}`,
          )
          .join(", ");
  };
  const shortest = together(villas, (p) =>
    p.minNights > 1 ? `at least ${p.minNights} nights` : "",
  );
  if (villas.length === 1) {
    const [p] = villas,
      limits = new Set(days.map((d) => included(p, d)));
    return say(
      lines(
        `${p.name}, entire villa${forGuests}, ${title}:`,
        days.length <= EACH
          ? found[0].map((d) => {
              const x = night(p, d);
              return `${weekdayDate(d.date)}: ${x.free ? `free, ${rupees(x.price)}${limits.size > 1 ? `, ${included(p, d.date)} guests included` : ""}` : x.no}`;
            })
          : summary(p, 0),
        `Prices are for one night.${limits.size === 1 ? ` ${[...limits][0]} guests are included.` : ""} Advance ${p.advancePercent} %.`,
        extraWords(p) && `${extraWords(p)}.`.replace(/^e/, "E"),
        shortest,
        more,
      ),
      form(p.name),
      page("Book " + p.name, "/villas/" + p.slug),
      hasRooms(p) &&
        ask("Couple rooms", `${p.name}, couple room, ${words || "free dates"}`),
    );
  }
  return say(
    lines(
      `Entire villa for one night${forGuests}, ${title}:`,
      villas.map(
        (p, i) =>
          p.name +
          ": " +
          (days.length <= FEW ? each(p, found[i]) : summary(p, i)),
      ),
      shortest,
      more,
    ),
    form(""),
    ...villas.map(again),
  );
}

/** Free or not, and the exact price, for a villa or for all of them. */
async function stay(q) {
  if (q.period) return period(q);
  const named = q.slugs.length ? q.slugs.map((s) => siteVilla(s).name) : [];
  const which = { dates: named.length === 1 ? named[0] : "", room: q.couple };
  if (!q.dates)
    return q.odd
      ? say("I do not know that date. Please choose it here:", which)
      : period({ ...q, period: coming() });
  const { from, to } = q.dates;
  if (from < today())
    return say("That date is over. Please choose a date from today on.", which);
  const villas = await every(q.slugs);
  const when = `from ${weekdayDate(from)} to ${weekdayDate(to)}`;

  if (q.couple) {
    const rooms = villas.filter(hasRooms);
    if (!rooms.length) return couple(q);
    const counts = await Promise.all(rooms.map((p) => freeRooms(p, from)));
    return say(
      lines(
        `Couple rooms on ${weekdayDate(from)}:`,
        rooms.map((p, i) =>
          counts[i]
            ? `${p.name}: ${plural(counts[i], "room")} free, ${rupees(p.dayPrice)} each, ${visitHours(p)}`
            : `${p.name}: no room is free`,
        ),
      ),
      ...rooms
        .filter((_, i) => counts[i])
        .map((p) => page("Book " + p.name, "/villas/" + p.slug)),
      { ...which, name: "Other dates" },
    );
  }

  const { adults, children } = q.guests || { adults: 2, children: 0 };
  const rows = await get(
    "/api/public/properties" +
      query({ checkIn: from, checkOut: to, adults, children }),
  );
  const found = rows.filter((r) => r.whole);
  const free = found.filter((r) => r.whole.available),
    name = (r) => siteVilla(r.slug)?.name || r.name,
    book = (r) => page("Book " + name(r), "/villas/" + r.slug),
    cost = (r) => `${name(r)}: ${rupees(r.whole.total)}`,
    // "Not available for these dates", or another reason, for example too many guests
    other = (r) => !/^not available/i.test(r.whole.reason || "not available");
  const nights =
    plural(nightsBetween(from, to), "night") +
    (q.guests ? " and " + plural(adults + children, "guest") : "");

  if (villas.length === 1) {
    const p = villas[0],
      row = found.find((r) => r.slug === p.slug);
    const rooms =
      hasRooms(p) && nightsBetween(from, to) === 1
        ? await freeRooms(p, from)
        : null;
    const roomLine =
      rooms !== null &&
      `Couple rooms on ${weekdayDate(from)}: ${rooms ? `${rooms} free, ${rupees(p.dayPrice)} each by the day` : "none is free"}.`;
    if (row?.whole.available)
      return say(
        lines(
          `Yes, ${p.name} is free ${when}.`,
          `Entire villa for ${nights}: ${rupees(row.whole.total)}, ${wholeStay(p, nightList(q.dates)).guests} guests included. Advance ${p.advancePercent} %.`,
          roomLine,
        ),
        book(row),
        { ...which, name: "Other dates" },
      );
    if (row && other(row))
      return say(`${p.name}: ${row.whole.reason}.`.replace(/\.\.$/, "."), {
        ...which,
        name: "Other dates",
      });
    const next = (
      await get(
        `/api/public/properties/${p.id}/availability${query({ from: addDays(from, 1), to: addDays(from, 60) })}`,
      )
    ).find((d) => d.wholeAvailable);
    return say(
      lines(
        `Sorry, the entire ${p.name} is not free ${when}.`,
        next && `Its next free night is ${weekdayDate(next.date)}.`,
        roomLine,
        free.length > 0 && "\nFree on your dates:",
        free.map(cost),
      ),
      { ...which, name: "Other dates" },
      ...free.map(book),
    );
  }
  const slugs = villas.map((p) => p.slug),
    mine = free.filter((r) => slugs.includes(r.slug)),
    taken = found.filter((r) => slugs.includes(r.slug) && !r.whole.available);
  return say(
    lines(
      mine.length
        ? `Free ${when}, entire villa for ${nights}:`
        : `Sorry, no entire villa is free ${when}.`,
      mine.map(cost),
      taken.filter((r) => !other(r)).length > 0 &&
        "\nNot free: " +
          taken
            .filter((r) => !other(r))
            .map(name)
            .join(", "),
      together(
        taken.filter(other).map((r) => ({ ...r, name: name(r) })),
        (r) => r.whole.reason,
        mine.length ? "The other villas: " : undefined,
      ),
    ),
    ...mine.map(book),
    { name: "Other dates", dates: "" },
    ask("Couple rooms", "Couple rooms at all villas"),
  );
}

async function place(q) {
  const chosen = q.slugs.length ? q.slugs.map(siteVilla) : list,
    one = chosen.length === 1 && chosen[0];
  // An address the owner wrote in the admin panel. The places are known without the backend too.
  const written = (await every(q.slugs).catch(() => [])).filter(
    (p) => p.address,
  );
  return say(
    lines(
      one
        ? `${one.name} is in ${one.place}, on the East Coast Road (ECR).`
        : [
            "Our villas are on the East Coast Road (ECR):",
            [...new Set(chosen.map((v) => v.place))].map((place) => {
              const there = chosen.filter((v) => v.place === place);
              return place + ": " + there.map((v) => v.name).join(", ");
            }),
          ],
      written.map(
        (p) => `${p.name}: ${[p.address, p.city].filter(Boolean).join(", ")}`,
      ),
      "The map shows the exact place and the way to it.",
    ),
    ...chosen.map((v) =>
      page(one ? "Open in Google Maps" : "Map: " + v.name, v.map),
    ),
    ask("Contact the owner"),
  );
}
async function book() {
  const { onlinePayments } = await siteConfig();
  return say(
    lines(
      "1. Open a villa and press Book This Villa.",
      "2. Choose your dates. Crossed-out dates are taken.",
      "3. Sign in, or create an account.",
      "4. Choose the entire villa or a couple room, fill in your details and press Submit.",
      onlinePayments
        ? "Then you pay the advance or the full amount."
        : "The owner then checks your request and answers you.",
    ),
    page("See the villas", "/villas"),
    { name: "Free dates", dates: "" },
  );
}
const track = () =>
  say(
    "Sign in under Track Your Booking to see your booking and to ask for a change.",
    page("Track your booking", "/account"),
  );
const photos = (q) =>
  say(
    "You find all photos and videos here:",
    page("Gallery", "/gallery"),
    ...q.slugs.map((s) => page(siteVilla(s).name, "/villas/" + s)),
  );
const villas = () =>
  say(
    "We have seven villas. Which one do you want to know about?",
    ...list.map((v) => ask(v.name)),
  );
async function about(q) {
  const [[p], words] = await Promise.all([every(q.slugs), siteWords()]);
  const v = inOwnWords(siteVilla(q.slugs[0]), words?.home);
  const { low } = p ? wholeStay(p, []) : {};
  return say(
    lines(
      `${v.name}: ${v.story}`,
      p && `Facilities: ${p.amenities.join(", ")}.`,
      p
        ? `Entire villa from ${rupees(low)} a night.${hasRooms(p) ? ` Couple room ${rupees(p.dayPrice)} by the day.` : ""}`
        : "This villa is not open for booking yet.",
    ),
    page("See " + v.name, "/villas/" + v.slug),
    p && ask("Price", v.name + " price"),
    p && { name: "Free dates", dates: v.name },
  );
}

const FREE =
  /ava[iy]?l|avali|availib|\bfree\b|vacan|\bempty\b|\bdates?\b|\bbooked\b|iruk+a|irukk?u|kidaik|காலி|கிடைக்/;
const PRICE =
  /pri[cs]e|pricing|\bcosts?\b|\brates?\b|charge|\brent(?:al)?\b|tarr?iff?|\bfees?\b|how much|\bamount\b|budget|cheap|evl?o|evva?lavu|விலை|கட்டண/;
const small =
  /\b(and|or|the|a|an|about|tell|me|details?|info(?:rmation)?|of|for|in|at|to|on|is|are|it|what|how|villas?|show|please|pls|more|i|want|need|know|also|then|hi|hello|hey|sir|bro|madam|ok|okay|this|that|resorts?|house|can|you|give|get|there|do|does|have|any|see|like|would|with|by|day|stay|we|us|my)\b/g;
/** Words that may stand beside "free" or "available" when it is about dates. */
const beside =
  /^(\d+|couples?|bhk|1bhk|rooms?|single|nights?|villas?|now|all|any|every|which|other|check|checkin|checkout|out|book|booking|open|let|not?|people|guests?|persons?|members?|adults?|kids?|children|currently|still|when|will|be|if|entire|whole|full|next|month|soon|possible|property|place|your|our|something|anything)$/;
/** "Is it free?" asks for dates, "is food free?" does not. */
const asksDates = (q) =>
  FREE.test(q.rest) &&
  !wanted(q).length &&
  !UNSURE.test(q.rest) &&
  q.rest
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .every((x) => FREE.test(x) || beside.test(x) || !x.replace(small, ""));
/** In the order of the answer. A question may ask for more than one of them. */
const topics = [
  ["cancel", /can[cs][ea]?l|cancle|refund|money back|no.?show|ரத்து/, cancel],
  ["stay", (q) => q.dates || q.period || q.odd || asksDates(q), stay],
  ["price", (q) => PRICE.test(q.rest) && !q.dates && !q.period, price],
  [
    "couple",
    (q) => q.couple && !q.dates && !q.period && !q.odd && !asksDates(q),
    couple,
  ],
  [
    "facility",
    (q) => wanted(q).length || /facilit|amenit|features?\b/.test(q.rest),
    facility,
  ],
  [
    "guests",
    (q) =>
      !q.dates &&
      !q.period &&
      (q.guests ||
        /how many (people|persons?|guests?|members?|can)|(extra|additional|more) (persons?|people|guests?|members?|adults?|heads?)|capacity|max(imum)?\b|(people|persons?|guests?|members?) (are )?allowed|\blimit\b/.test(
          q.rest,
        )),
    guests,
  ],
  [
    "times",
    (q) =>
      /timings?|what time|check.?(in|out) time|\bearly\b|\blate\b|\bhours\b/.test(
        q.rest,
      ) ||
      (!q.dates && /check.?(in|out)\b/.test(q.rest)),
    times,
  ],
  [
    "pay",
    /advance|\bdeposit|\bpay(?:ment|ing)?s?\b|\bupi\b|g.?pay|google pay|phone ?pe|razorpay|\bcards?\b|\bcash\b|\bgst\b|\btax/,
    pay,
  ],
  [
    "place",
    /\bwhere\b|how (?:to|do i|can i|do we|can we) (?:reach|get there|come)(?!.*owner)|location|address|\bmaps?\b|direction|how far|kovalam|nemmeli|nemmeleei/,
    place,
  ],
  ["photos", /photo|\bpics?\b|picture|images?\b|video|gallery/, photos],
  [
    "contact",
    /contact|\bowner\b|whats ?app|(phone|mobile|your|ur|contact)\s*(no\b|numbers?)|^\W*numbers?\W*$|\bcall\b|\bhuman\b|\bsupport\b|\bmanager\b|talk to|speak|wasim|தொடர்பு/,
    reach,
  ],
  ["unknown", UNSURE, unknown],
  ["track", /\btrack|my booking|log ?in|sign ?in|\baccount\b|password/, track],
];
const HELLO =
  /^\W*(hi+|hello+|hey+|hai|helo|vanakkam|வணக்கம்|namaste|good (morning|afternoon|evening|night))\b/;

/**
 * { text, acts, memory }. `memory` is what the guest spoke about before, so "and Sky Heaven?" is understood.
 * Never throws: when something cannot be checked, the guest gets the owner's numbers.
 */
export async function answer(asked, memory = {}) {
  const text = asked
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const found = readVillas(text),
    time = readPeriod(found.rest),
    // "Friday next week"
    { rest, dates, nights } = readDates(
      time.rest,
      time.period?.first > today() ? time.period.first : undefined,
    );
  const q = {
    asked,
    text,
    rest,
    dates,
    // A date says more than "weekend"
    period: dates ? undefined : time.period,
    slugs: found.slugs,
    guests: readGuests(rest),
    // "31 feb": a date that does not exist
    odd: !dates && new RegExp(`\\d\\s*${M}|\\b${M}\\s*\\d`).test(rest),
    couple:
      /couple|1\s*bhk|one bhk|\bsingle room|\brooms?\b(?!.*\bhow many)|day (visit|use|out|outing|stay)|by the day|hourly|unmarried|lovers?/.test(
        rest,
      ) && !/how many rooms|bed\s?rooms?|room service/.test(rest),
  };
  try {
    const own = (await siteWords().catch(() => null))?.concierge?.items || [];
    const bare = (x) =>
      x
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    const known = own.find((x) => bare(x.question) === bare(asked));
    if (known) return { ...say(known.answer), memory };

    let topic = topics.filter(([, test]) =>
      typeof test === "function" ? test(q) : test.test(q.rest),
    );
    const has = (name) => topic.some(([n]) => n === name);
    // "Is the advance refunded when I cancel?" is about cancelling
    if (has("cancel"))
      topic = topic.filter(([n]) => ["cancel", "contact"].includes(n));
    // Anything else in the question that nobody here can be sure about
    const more = rest.replace(small, " ").replace(/[^\p{L}]+/gu, "");
    // "And Sky Heaven?": the same question about another villa. "And on Sunday?": the same villa.
    if (
      !q.slugs.length &&
      memory.slugs?.length &&
      !/\b(all|any|other|which|every)\b/.test(text)
    ) {
      if (nights && (memory.dates || memory.period) && !dates)
        q.slugs = memory.slugs;
      else if (
        topic.length &&
        !topic.every(([n]) => ["contact", "cancel", "track"].includes(n))
      )
        q.slugs = memory.slugs;
    }
    // "Couple rooms", and then only "on Sunday"
    if (
      (dates || q.period) &&
      memory.couple &&
      !found.slugs.length &&
      !/\ball\b|villa/.test(text)
    )
      q.couple = true;
    // "Is Chess Villa free too?" on the dates of the question before
    if (
      has("stay") &&
      !dates &&
      !q.period &&
      found.slugs.length &&
      memory.topic === "stay" &&
      // The same villa again is a new question
      found.slugs.join() !== memory.slugs?.join()
    ) {
      q.dates = memory.dates;
      q.period = memory.period;
    }
    // "How much is the advance?" is not about the price, and "price of breakfast?" not about the villas
    if (
      has("price") &&
      ((has("pay") &&
        !/pri[cs]e|\brates?\b|\bcosts?\b|\brent|villa/.test(rest)) ||
        (has("unknown") && !found.slugs.length))
    )
      topic = topic.filter(([n]) => n !== "price");
    // Fourteen people were told a moment ago
    if (!q.guests && memory.guests) q.guests = memory.guests;
    if (has("price") && has("couple"))
      topic = topic.filter(
        ([n]) => n !== (q.slugs.length ? "couple" : "price"),
      );
    // "This weekend for 2 nights" begins on Friday, "for 3 nights" where the answer before began
    const start = q.period
      ? q.period.kind === "weekend" && nights > 1 && nightsOf(q.period)[0]
      : memory.dates?.from || (memory.period && nightsOf(memory.period)[0]);
    if (nights && start && !dates) {
      q.dates = { from: start, to: addDays(start, nights) };
      q.period = undefined;
      topic = topics.filter(([n]) => n === "stay");
    }
    if (!topic.length && found.slugs.length && !more && memory.topic) {
      topic = topics.filter(([n]) => n === memory.topic);
      if (memory.topic === "stay") {
        q.dates = memory.dates;
        q.period = memory.period;
      }
      q.rest = memory.rest || "";
      q.couple = !!memory.couple;
    }
    const general = ["cancel", "contact", "track", "photos", "place"];
    if (q.slugs.length && topic.some(([n]) => !general.includes(n))) {
      const open = await every(q.slugs);
      if (!open.length)
        return {
          ...unsure(
            q.slugs.map((s) => siteVilla(s).name).join(" and ") +
              " cannot be booked on the website at the moment. Please ask the owner:",
            q,
          ),
          memory,
        };
      q.slugs = open.map((p) => p.slug);
    }
    if (topic.length) {
      const parts = [];
      for (const [, , reply] of topic.slice(0, 3)) parts.push(await reply(q));
      const acts = parts.flatMap((x) => x.acts).filter(Boolean);
      const key = (a) => (a.contact ? "contact" : a.name || "dates");
      return {
        text: parts.map((x) => x.text).join("\n\n"),
        acts: acts.filter(
          (a, i) => acts.findIndex((b) => key(b) === key(a)) === i,
        ),
        memory: {
          topic: topic[0][0],
          slugs: q.slugs,
          dates: q.dates || (q.period ? undefined : memory.dates),
          period: q.period || (q.dates ? undefined : memory.period),
          guests: q.guests,
          couple: q.couple,
          rest: q.rest,
        },
      };
    }
    const reply =
      q.slugs.length === 1 && !more
        ? await about(q)
        : q.slugs.length > 1 && !more
          ? await price(q)
          : /\bhow (do|can|to).*\bbook|\bbook(ing)?\b|reserv|பதிவு/.test(rest)
            ? await book(q)
            : /thank|\btha?n?ks\b|\bthx\b|nandri|நன்றி/.test(rest)
              ? say("You are welcome. Ask me anything else about our villas.")
              : /^\W*(bye|good ?bye|see you)\b/.test(rest)
                ? say("Goodbye. We hope to see you at the beach.")
                : /who are you|are you (a )?(bot|robot|human|real)|your name/.test(
                      rest,
                    )
                  ? say(
                      "I am the automatic helper of ECR Beach Stays. I check prices and free dates in the booking system, the same one the owner uses.",
                      ask("Contact the owner"),
                    )
                  : HELLO.test(rest) &&
                      !more.replace(
                        /^(hi+|hello+|hey+|hai|helo|vanakkam|namaste|good(morning|afternoon|evening|night))/,
                        "",
                      )
                    ? hello()
                    : !more && /villas?|resorts?|house|options?/.test(rest)
                      ? villas()
                      : unsure(
                          "I am not sure about that, and I do not want to tell you something wrong. Please ask the owner:",
                          q,
                        );
    return {
      ...reply,
      acts: reply.acts.filter(Boolean),
      memory: q.slugs.length ? { ...memory, slugs: q.slugs } : memory,
    };
  } catch (error) {
    console.warn("The chat could not check this:", error?.message);
    return {
      ...unsure(
        "I cannot check this at the moment. Please try again in a minute, or ask the owner:",
        q,
      ),
      memory,
    };
  }
}

export const hello = () =>
  say(
    "Hello! I am the automatic helper of ECR Beach Stays. Ask me about prices, free dates, cancellation, or how to reach the owner.",
  );
/** Always there below the conversation. */
export const starters = [
  ask("Prices", "Prices of all villas"),
  { name: "Free dates", dates: "" },
  ask("Couple rooms", "Couple rooms at all villas"),
  ask("Cancellation policy"),
  ask("Check-in times", "Check-in times of all villas"),
  ask("Contact the owner"),
  ask("How to book"),
];
