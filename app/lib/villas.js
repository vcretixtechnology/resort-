import { api } from "./api";
import { list } from "../data";
import { addDays, clock, monthStart, plural, weekday } from "./format";

let all;
/** Villas open for booking, as { slug: { fromPrice, rating, … } }. Shared by the whole page. */
export function openVillas() {
  all ||= api("/api/public/properties").then(
    (rows) => Object.fromEntries(rows.map((p) => [p.slug, p])),
    (error) => {
      all = undefined;
      throw error;
    },
  );
  return all;
}
/** One villa with rooms, extras and rules. Null when the owner has not opened it for booking. */
export const villaDetails = (slug, signal) =>
  api("/api/public/properties/" + slug, { signal }).catch((error) => {
    if (error.status === 404) return null;
    throw error;
  });

/** Nights from the month of `from` to the end of the month after `month`, as { "2026-12-28": day }. */
export async function loadNights(propertyId, from, month, signal) {
  const start = monthStart(from && from < month ? from : month);
  const end = [
    addDays(monthStart(month, 2), -1),
    addDays(start, 400),
  ].sort()[0];
  const days = await api(
    `/api/public/properties/${propertyId}/availability?from=${start}&to=${end}`,
    { signal },
  );
  return Object.fromEntries(days.map((d) => [d.date, d]));
}

export const siteVilla = (slug) => list.find((v) => v.slug === slug);
/** The line under "Seven villas on the East Coast Road", unless the owner wrote another one. */
export const welcome =
  "Every villa has pool access, and one pool is on the roof. Choose a house and pick your dates.";
/** A villa with the words the owner wrote for it under Home page in the admin panel. */
export const inOwnWords = (v, home) => {
  const own = home?.villas?.[v.slug];
  return {
    ...v,
    story: own?.story || v.story,
    features: own?.features?.length ? own.features : v.features,
  };
};

// ----- What a night costs, how many guests its price includes and how many may come. Nights: 1, Monday, to 7, Sunday. -----
export const nightNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
export const nightOf = (p, n) => {
  const own = p.nightRates?.find((r) => r.night === n),
    guests = own?.guests ?? p.baseGuests;
  return {
    price:
      own?.price ??
      (p.weekendDays?.includes(n) ? p.weekendPrice : p.weekdayPrice),
    guests,
    most: Math.max(p.maxGuests, guests),
  };
};
/** The week as few lines: [["Monday to Thursday", { price, guests }], ["Friday", …], …] */
export function weekPrices(p) {
  const lines = [];
  nightNames.forEach((name, i) => {
    const night = nightOf(p, i + 1),
      last = lines.at(-1);
    if (last?.price === night.price && last.guests === night.guests)
      last.to = name;
    else lines.push({ from: name, ...night });
  });
  return lines.map(({ from, to, ...night }) => [
    to ? from + " to " + to : from,
    night,
  ]);
}
/** For the whole villa on these dates, or on any night when no dates are chosen. */
export function wholeStay(p, dates) {
  const nights = dates.length
    ? dates.map((d) => nightOf(p, weekday(d) || 7))
    : nightNames.map((_, i) => nightOf(p, i + 1));
  const guests = nights.map((n) => n.guests),
    prices = nights.map((n) => n.price);
  return {
    guests: dates.length ? Math.min(...guests) : Math.max(...guests),
    most: Math.min(...nights.map((n) => n.most)),
    low: Math.min(...prices),
    high: Math.max(...prices),
  };
}
/** "10 guests included, 15 on Saturday night" */
export function guestsIncluded(p) {
  const usual = p.baseGuests ?? p.maxGuests,
    more = (p.nightRates || []).filter((r) => r.guests > usual);
  return (
    plural(usual, "guest") +
    " included" +
    more
      .map((r) => `, ${r.guests} on ${nightNames[r.night - 1]} night`)
      .join("")
  );
}
/** The most guests in one couple room by the day; its price is for `dayGuests` of them. */
export const roomMost = (p) =>
  Math.max(p.dayGuests, ...p.rooms.map((r) => r.capacity));
/** Whoever comes beyond the included places pays extra, adults first: the backend's rule for one night or one day visit. */
export function extraGuests(p, included, adults, children) {
  const all = Math.max(0, adults + children - included),
    grown = Math.max(0, adults - included);
  return {
    count: all,
    price: grown * p.extraAdultPrice + (all - grown) * p.extraChildPrice,
  };
}
export const visitHours = (p) => clock(p.dayFrom) + " to " + clock(p.dayUntil);

export const timesText = (p) =>
  "Check-in from " +
  clock(p.checkInTime) +
  ", check-out by " +
  clock(p.checkOutTime);
