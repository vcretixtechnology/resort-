// Dates travel as "2026-12-28" and money as whole paise, exactly as the backend sends them.
const DAY = 86400000;
const utc = (iso) => Date.parse(iso + "T00:00:00Z");
export const addDays = (iso, n) =>
  new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
/** Today at the villas, whatever time zone the visitor is in. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const monthStart = (iso, offset = 0) => {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
};
export const weekday = (iso) => new Date(utc(iso)).getUTCDay();
const shown = (options) => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return (iso) => (iso ? f.format(utc(iso)) : "");
};
export const date = shown({ day: "numeric", month: "short", year: "numeric" });
export const monthName = shown({ month: "long", year: "numeric" });
export const weekdayDate = shown({
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export const longDay = shown({
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
export const moment = (instant) =>
  instant
    ? new Date(instant).toLocaleString("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
    : "";
/** "14:00:00" to "2:00 pm" */
export const clock = (time) => {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  return (
    (h % 12 || 12) + ":" + String(m).padStart(2, "0") + (h < 12 ? " am" : " pm")
  );
};
export const rupees = (paise) =>
  (paise < 0 ? "−" : "") +
  "₹" +
  (Math.abs(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
export const plural = (n, one, many = one + "s") =>
  n + " " + (n === 1 ? one : many);
export const guestsText = (adults, children) =>
  plural(adults, "adult") +
  (children ? ", " + plural(children, "child", "children") : "");
/** How the subject of a booking request begins: "Booking request: White Villa, 30 Dec 2026 to 31 Dec 2026" */
export const REQUEST = "Booking request: ";
/** The first date after a stay. A day visit starts and ends on the same date. */
export const over = (stay) =>
  stay.mode === "DAY" ? addDays(stay.checkOut, 1) : stay.checkOut;
export const stayDates = (stay) =>
  stay.mode === "DAY"
    ? date(stay.checkIn) + ", day visit"
    : date(stay.checkIn) + " – " + date(stay.checkOut);
const words = {
  HELD: "Waiting for payment",
  CHECKED_IN: "Checked in",
  CHECKED_OUT: "Stay completed",
  NO_SHOW: "No-show",
  ADVANCE: "Advance paid",
  PENDING: "Not paid",
  UPI: "UPI",
  WEBSITE: "Web booking",
  WALK_IN: "Walk-in booking",
  PHONE: "Call booking",
  EXTERNAL: "Other website",
};
/** CONFIRMED to "Confirmed" */
export const label = (code) =>
  words[code] ||
  (code ? code[0] + code.slice(1).toLowerCase().replaceAll("_", " ") : "");
export const PHONE = "\\+?[0-9 \\-]{7,20}";
