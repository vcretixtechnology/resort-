import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { brand, cancelling, list, photo } from "../data";
import {
  CalendarDays,
  House,
  Users,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
} from "lucide-react";
import { api, download, siteConfig } from "../lib/api";
import { loadProfile, loginReady, useSession } from "../lib/auth";
import {
  addDays,
  date,
  guestsText,
  monthName,
  monthStart,
  nightsBetween,
  over,
  PHONE,
  plural,
  REQUEST,
  rupees,
  stayDates,
  today,
  weekday,
} from "../lib/format";
import {
  extraGuests,
  guestsIncluded,
  loadNights,
  nightOf,
  openVillas,
  roomMost,
  siteVilla,
  timesText,
  villaDetails,
  visitHours,
  wholeStay,
} from "../lib/villas";
import { AuthForm } from "./AuthForm";
import { Payment } from "./Payment";
import {
  Facts,
  Form,
  Loading,
  Notice,
  PriceLines,
  Stepper,
  useAction,
  useLoad,
} from "./ui";
import { Accept, ContactDetails } from "./Visit";

const RoomView = dynamic(() => import("./Gallery").then((m) => m.RoomView));

export const useOpenVillas = () => useLoad(openVillas, []).data || {};
export const fromPrice = (villa) =>
  villa?.fromPrice != null
    ? "From " + rupees(villa.fromPrice) + " a night"
    : "";

/** Every villa in the list leads to its own page, unless `leave` keeps the guest here. */
export function Choices({ leave }) {
  const open = useOpenVillas();
  return (
    <>
      {list.map((v) => (
        <a
          className="choice"
          key={v.slug}
          href={"/villas/" + v.slug}
          onClick={(e) => leave?.(e, v)}
        >
          <img src={photo(v.photos[0])} alt="" />
          <span>
            {v.name}
            {open[v.slug]?.dayPrice > 0 && (
              <small>Couple 1BHK {rupees(open[v.slug].dayPrice)} by day</small>
            )}
          </span>
          <ArrowRight />
        </a>
      ))}
    </>
  );
}

const fmt = (iso) => date(iso) || "Select date";

/** `can(day)` says which days may be picked, `mark(day)` adds a class, `onMonth` hears which month is shown. */
export function Calendar({ a = "", b = "", pick, can, mark, onMonth, start }) {
  const now = today(),
    [month, set] = useState(monthStart(start || a || now));
  const go = (offset) => {
    const next = monthStart(month, offset);
    set(next);
    onMonth?.(next);
  };
  const length = nightsBetween(month, monthStart(month, 1));
  return (
    <>
      <div className="row">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= monthStart(now)}
          onClick={() => go(-1)}
        >
          <ChevronLeft />
        </button>
        <span aria-live="polite">{monthName(month)}</span>
        <button type="button" aria-label="Next month" onClick={() => go(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="days">
        {"SMTWTFS".split("").map((d, i) => (
          <small key={i}>{d}</small>
        ))}
        {Array.from({ length: weekday(month) }, (_, i) => (
          <span key={"s" + i} />
        ))}
        {Array.from({ length }, (_, i) => {
          const n = addDays(month, i),
            picked = n === a || n === b,
            sign = (n >= now && mark?.(n)) || "";
          return (
            <button
              type="button"
              key={n}
              aria-label={fmt(n)}
              aria-current={picked ? "date" : undefined}
              disabled={!pick || n < now || (can && !can(n))}
              className={
                (picked
                  ? "primary"
                  : a && b && n > a && n < b
                    ? "between"
                    : "") +
                " " +
                sign
              }
              title={
                { taken: "Already booked", part: "Only couple rooms are free" }[
                  sign
                ]
              }
              onClick={() => pick?.(n)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </>
  );
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b]
    .map(
      (x, i) =>
        ([4, 6, 8, 10].includes(i) ? "-" : "") +
        x.toString(16).padStart(2, "0"),
    )
    .join("");
}

export function useBooking(initial, step, open) {
  const session = useSession();
  const [v, select] = useState(initial),
    [a, start] = useState(""),
    [b, end] = useState(""),
    [ad, adult] = useState(2),
    [ch, child] = useState(0),
    [info, save] = useState(null),
    [kind, setKind] = useState(""), // "VILLA" or "COUPLE", asked where rooms are also let by the day
    [whole, setWhole] = useState(null),
    [roomIds, setRooms] = useState([]),
    [extras, setExtras] = useState({}),
    [held, hold] = useState(null),
    [notice, tell] = useState(""),
    [month, look] = useState(monthStart(today())),
    [authMode, setAuthMode] = useState("Sign in"),
    [after, goAfter] = useState("Check-in"),
    [viewed, view] = useState(null), // the bedroom whose photos are open
    attempt = useRef(null);
  const act = useAction();

  const villa = useLoad(
    (signal) => (v ? villaDetails(v.slug, signal) : undefined),
    [v?.slug],
  );
  const config = useLoad(() => siteConfig(), []);
  // `useLoad` keeps the last answer while loading, so make sure it is about this villa
  const p = villa.data?.slug === v?.slug ? villa.data : null;
  const notOpen = !villa.loading && !villa.error && villa.data === null;
  // Everything a guest books or asks for is kept in their account
  const account = !!p && loginReady;
  // Without payments the guest sends a request instead of reserving
  const online = account && !!config.data?.onlinePayments;
  const visit = kind === "COUPLE"; // a room by the day, without a night
  const undecided = p?.dayPrice != null && !kind;

  const choosing = step.startsWith("Check-") || step === "Accommodation";
  const nights = useLoad(
    (signal) =>
      p && choosing
        ? loadNights(
            p.id,
            a,
            step === "Accommodation" ? monthStart(b || a) : month,
            signal,
          ).then((days) => ({ id: p.id, days }))
        : undefined,
    [p?.id, month, step],
  );
  const days = nights.data?.id === p?.id ? nights.data?.days : undefined;

  useEffect(() => {
    if (p)
      setWhole(
        !p.roomBookingEnabled ? true : !p.wholeBookingEnabled ? false : null,
      );
    setKind("");
    setRooms([]);
    setExtras({});
  }, [p?.id]);

  // ----- What can be chosen -----
  const stayNights =
    a && b
      ? Array.from({ length: nightsBetween(a, b) }, (_, i) => addDays(a, i))
      : [];
  const free = days
    ? (p?.rooms || []).filter((r) =>
        visit
          ? days[a]?.dayRoomIds.includes(r.id)
          : stayNights.every((n) => days[n]?.freeRoomIds.includes(r.id)),
      )
    : [];
  const wholeFree = !!days && stayNights.every((n) => days[n]?.wholeAvailable);
  const entire = whole && !visit;
  const chosen = entire
    ? []
    : roomIds.filter((id) => free.some((r) => r.id === id));
  // The backend does not answer: dates can be chosen all the same and are checked before the rooms are shown
  const unchecked = !days && !!(villa.error || config.error || nights.error);
  // Taken dates can be picked as well: the guest is then told so and offered something else
  const canStart = (d) => d >= today() && (notOpen || unchecked || !!days?.[d]);
  const canEnd = (d) => {
    if (!a || d < a) return false;
    if (d === a) return p?.dayPrice != null; // a couple by the day
    const n = nightsBetween(a, d);
    if (notOpen || (unchecked && !p)) return n <= 30;
    return (
      !!p &&
      n >= p.minNights &&
      n <= p.maxNights &&
      (unchecked || !!days?.[addDays(d, -1)])
    );
  };
  // `full` is the first night the villa is taken. A couple may still find a room for the day of arrival.
  const known = !notOpen && !!days?.[a];
  const full = known
    ? (stayNights.length ? stayNights : [a]).find(
        (n) => days[n] && !days[n].bookable,
      )
    : undefined;
  const dayOnly = !!a && a === b;
  const coupleFree = known && days[a].dayRoomIds.length > 0;
  const clash = !known || coupleFree ? undefined : visit || dayOnly ? a : full;
  const villaFull = coupleFree && !dayOnly && !visit ? full : undefined;
  const trouble = clash || villaFull;
  // The message is under the calendar, which may fill the whole box
  const told = useRef(null);
  useEffect(() => {
    if (trouble || notice || act.error)
      told.current?.scrollIntoView({ block: "nearest" });
  }, [trouble, a, b, step, notice, act.error]);

  useEffect(() => {
    if (!unchecked || !choosing) return;
    const timer = setTimeout(() => {
      if (villa.error) villa.reload();
      if (config.error) config.reload();
      if (nights.error) nights.reload();
    }, 5000);
    return () => clearTimeout(timer);
  }, [unchecked, choosing, villa.error, config.error, nights.error]);

  const stay = useMemo(
    () =>
      p && a && b && !undecided && (entire || chosen.length)
        ? {
            propertyId: p.id,
            mode: visit ? "DAY" : entire ? "WHOLE" : "ROOMS",
            roomIds: chosen,
            checkIn: a,
            checkOut: visit ? a : b,
            adults: ad,
            children: ch,
            addons: Object.entries(extras)
              .filter(([, quantity]) => quantity > 0)
              .map(([id, quantity]) => ({ id, quantity })),
            couponCode: null,
            nonRefundable: false,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p?.id, a, b, kind, whole, chosen.join(), ad, ch, JSON.stringify(extras)],
  );
  const stayKey = JSON.stringify(stay);
  // With the guest details `days` is not loaded, so the chosen stay is kept as it was priced
  const [priced, keep] = useState(null);
  const pricing = step === "Accommodation" || step === "Guest details";
  const current = step === "Accommodation" ? stay : priced;
  const quoted = useLoad(
    async (signal) => {
      if (!pricing || !current) return undefined;
      await new Promise((r) => setTimeout(r, 300));
      signal.throwIfAborted();
      const answer = await api("/api/public/quote", {
        method: "POST",
        body: current,
        signal,
      });
      return { ...answer, key: JSON.stringify(current) };
    },
    [pricing, JSON.stringify(current), session.profile?.id, step],
  );
  const quote =
    !quoted.loading &&
    !quoted.error &&
    quoted.data?.key === JSON.stringify(current)
      ? quoted.data
      : null;

  // ----- Moving through the steps -----
  const next = () =>
    go(
      !a
        ? "Check-in"
        : !b
          ? "Check-out"
          : notOpen
            ? "Guest details"
            : "Accommodation",
    );
  // Everyone may choose dates. What comes after them is for people with an account.
  const member = (to) => {
    if (!loginReady || session.user) return open(to);
    goAfter(to);
    open("Create account");
  };
  const booked = !v
    ? "your stay"
    : v.name +
      (a && b ? ", " + date(a) + (dayOnly ? "" : " to " + date(b)) : "");
  // Most guests are new, so the box starts with a new account
  const welcome = {
    "Create account": `Create your account to book ${booked}. It keeps all your bookings in one place.`,
    "Sign in": `Sign in to book ${booked}.`,
    "Reset password": "We will email you a link to choose a new password.",
  }[step];
  const asking = !!welcome;
  useEffect(() => {
    if (asking && session.user) open(after);
  }, [asking, session.user, after]);
  function go(to) {
    if (!v) open("Select villa");
    else if (to.startsWith("Check-") || to === "Guests") open(to);
    else member(to);
  }
  function book(x) {
    tell("");
    act.setError(null);
    if (held?.status === "HELD") return open("Payment");
    if (x) {
      if (x.slug !== v?.slug) {
        start("");
        end("");
      }
      select(x);
      open("Check-in");
    } else open("Select villa");
  }

  /** Rooms that wait for their payment are not left behind, and this villa's own page is already open. */
  function leave(event, x) {
    const waiting = held?.status === "HELD";
    if (!waiting && x !== initial) return;
    event.preventDefault();
    open(waiting ? "Payment" : "");
  }

  function forget() {
    attempt.current = null;
    hold(null);
  }

  /** Reserves the rooms. Repeating it after a lost answer sends the same id, so it can never book twice. */
  const reserve = (who) =>
    act.run(async () => {
      const key = JSON.stringify([priced, who]);
      if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
      let made;
      try {
        made = await api("/api/bookings", {
          method: "POST",
          body: {
            stay: priced,
            guestName: who.fullName,
            guestPhone: who.phone,
            specialRequests: who.requests,
            expectedTotal: quote.quote.total,
            requestId: attempt.current.id,
          },
        });
      } catch (error) {
        return recover(error);
      }
      if (!["HELD", "CONFIRMED"].includes(made.status)) {
        attempt.current = null;
        throw new Error(
          "That reservation has ended. Please press the button again.",
        );
      }
      tell("");
      hold(made);
      open(made.status === "HELD" ? "Payment" : "Booking confirmed");
    });

  async function recover(error) {
    switch (error.code) {
      case "PRICE_CHANGED":
        quoted.reload();
        return tell(error.message);
      case "SIGN_IN":
        return open("Guest details");
      case "REQUEST_REUSED":
        attempt.current = null;
        throw error;
      case "DATES_UNAVAILABLE": {
        attempt.current = null;
        // Perhaps the guest holds these dates already, in another tab or from a moment ago
        const mine = (await api("/api/bookings")).find(
          (x) =>
            x.status === "HELD" &&
            x.propertyId === priced.propertyId &&
            x.checkIn < over(priced) &&
            over(x) > priced.checkIn,
        );
        if (mine) {
          hold(await api("/api/bookings/" + mine.id));
          tell(
            "You are already holding these dates. Finish paying for them here.",
          );
          return open("Payment");
        }
        tell(
          "Someone has just booked this. The choices below show what is still free.",
        );
        return open("Accommodation");
      }
      default:
        throw error;
    }
  }

  const release = async (booking) => {
    const latest = await api("/api/bookings/" + booking.id);
    if (latest.status === "HELD")
      await api("/api/bookings/" + booking.id + "/cancel", {
        method: "POST",
        body: {
          reason: "Changed before paying",
          expectedRefund: latest.cancellation.refund,
        },
      });
    else if (latest.status === "CONFIRMED") {
      hold(latest);
      return open("Booking confirmed");
    }
    forget();
    tell("");
    if (v?.slug !== booking.propertySlug)
      select(siteVilla(booking.propertySlug));
    open(a && b ? "Accommodation" : "Check-in");
  };

  function paymentChanged(latest) {
    if (latest.status === "HELD") return hold(latest);
    if (["CONFIRMED", "CHECKED_IN"].includes(latest.status)) {
      hold(latest);
      return open("Booking confirmed");
    }
    forget();
    tell(
      latest.paid > 0
        ? "Your payment arrived after the reservation had ended and the rooms were taken. We are returning the full amount."
        : "The reservation time ran out before payment, so the rooms were released. You can book again below.",
    );
    open(a && b ? "Accommodation" : "Check-in");
  }

  const when = visit ? "day visit on " + date(a) : date(a) + " to " + date(b);
  const sendRequest = (who) =>
    act.run(async () => {
      await api("/api/public/enquiries", {
        method: "POST",
        body: {
          propertyId: p?.id ?? null,
          name: who.fullName,
          email: who.email,
          subject: `${REQUEST}${v.name}, ${when}`,
          // The desk fills its form from these lines: askedFor in admin/Bookings.jsx
          message: [
            `${v.name}, ${when} (${visit ? visitHours(p) : plural(stayNights.length, "night")})`,
            guestsText(ad, ch),
            quote &&
              priced &&
              describe(p, priced) +
                ", shown price " +
                rupees(quote.quote.total),
            "Phone: " + who.phone,
            who.requests && "Requests: " + who.requests,
          ]
            .filter(Boolean)
            .join("\n"),
        },
      });
      open("Request sent");
    });

  // ----- What is shown -----
  // More guests than the price includes may come, and each of them costs extra
  const extra = p?.extraAdultPrice > 0 && rupees(p.extraAdultPrice);
  const roomRule = p?.dayPrice != null && (
    <p>
      One room is for {plural(p.dayGuests, "guest")}, and one guest pays the
      same price.
      {extra &&
        roomMost(p) > p.dayGuests &&
        ` Each extra guest costs ${extra}, up to ${plural(roomMost(p), "guest")} in a room.`}
    </p>
  );
  const summary = (
    <p>
      {v?.name} ·{" "}
      {visit || dayOnly ? fmt(a) + ", day visit" : fmt(a) + " – " + fmt(b)}
      <br />
      {visit && p && visitHours(p) + " · "}
      {!undecided && guestsText(ad, ch)}
    </p>
  );
  const panel = (
    <div className="bar">
      {[
        ["Villa", v?.name || "Choose a villa", House],
        ["Check-in", fmt(a), CalendarDays],
        ["Check-out", fmt(visit ? a : b), CalendarDays],
        ["Guests", plural(ad + ch, "guest"), Users],
      ].map(([label, value, Icon], i) => (
        <button
          key={label}
          onClick={() =>
            i === 0
              ? open("Select villa")
              : go(i === 2 && !a ? "Check-in" : label)
          }
        >
          <Icon />
          <span>
            <small>{label}</small>
            {value}
          </span>
          {(i === 0 || i === 3) && <ChevronDown />}
        </button>
      ))}
      <button className="check-dates" onClick={next}>
        Check availability <ArrowRight />
      </button>
    </div>
  );
  const broken = villa.error || config.error;
  // The website is online but its booking backend is not (cloudflare/site.js): said before anything is chosen
  const notYet = broken?.code === "NOT_OPEN";
  const problem = notYet ? (
    <>
      <Notice error={broken} />
      <ContactDetails />
    </>
  ) : (
    broken && (
      <>
        <Notice error={broken} />
        <button
          className="line"
          onClick={() => {
            villa.reload();
            config.reload();
          }}
        >
          Try again
        </button>
      </>
    )
  );
  // Crossed out: nothing is left. A dot: a room is taken, so the entire villa is not free, but a couple finds a room
  const sign = (d) =>
    notOpen || !days?.[d] || days[d].bookable
      ? ""
      : days[d].dayRoomIds.length
        ? "part"
        : "taken";
  const roomsLeft = !!villaFull && days[villaFull].freeRoomIds.length > 0;
  const oops = (
    <Notice>
      {roomsLeft
        ? `Oops! Not every room is free on ${date(villaFull)}, so the entire villa cannot be booked. Try a couple room, a different date or a different villa.`
        : villaFull
          ? `Oops! The entire villa is already booked on ${date(villaFull)}. Try a different date, a different villa or a couple room.`
          : `Oops! ${clash ? date(clash) + " is" : "These dates are"} already booked. Try a different date or a different villa.`}
    </Notice>
  );
  const otherVillas = (
    <button className="line" onClick={() => open("Select villa")}>
      See other villas
    </button>
  );

  let body = null;
  if (step === "Select villa") body = <Choices leave={leave} />;
  else if (asking)
    body = session.loading ? (
      <Loading />
    ) : (
      <>
        <p>{welcome}</p>
        <AuthForm
          mode={step === "Create account" ? "Register" : step}
          setMode={(to) => open(to === "Register" ? "Create account" : to)}
        />
      </>
    );
  else if (step === "Payment" && held)
    body = (
      <>
        <BookingSummary booking={held} />
        <Payment
          booking={held}
          changed={paymentChanged}
          release={release}
          note={notice}
        />
      </>
    );
  else if (step === "Booking confirmed" && held)
    body = <Confirmed booking={held} />;
  else if (step === "Request sent")
    body = (
      <>
        {summary}
        <Notice good>
          Your request is with us. We will reply to {info?.email}. Nothing is
          reserved until we confirm it.
        </Notice>
        {session.profile && (
          <p>
            You can follow it under <a href="/account">Track your booking</a>.
          </p>
        )}
        <button className="primary" onClick={() => open("")}>
          Done
        </button>
      </>
    );
  else if (
    !v &&
    (step.startsWith("Check-") ||
      ["Accommodation", "Guest details"].includes(step))
  )
    body = <Choices leave={leave} />;
  else if (notYet || (broken && step === "Accommodation")) body = problem;
  else if (step.startsWith("Check-"))
    body = (
      <>
        <Notice>{notice}</Notice>
        <p>
          {v.name}
          <br />
          {fmt(a) + " — " + fmt(b)}
        </p>
        <Calendar
          key={step + v?.slug}
          a={a}
          b={b}
          start={month > today() ? month : undefined}
          onMonth={look}
          can={(d) =>
            step === "Check-out" && a
              ? canEnd(d) ||
                (canStart(d) &&
                  !(d > a && nightsBetween(a, d) < (p?.minNights || 1)))
              : canStart(d)
          }
          mark={sign}
          pick={(n) => {
            tell("");
            setKind("");
            if (step === "Check-in" || !canEnd(n)) {
              start(n);
              end("");
              if (
                step === "Check-in" &&
                (!days || days[n].bookable || days[n].dayRoomIds.length)
              )
                open("Check-out");
            } else end(n);
          }}
        />
        {unchecked ? (
          <p role="status">
            Choose your dates. We check whether they are free as soon as our
            booking service answers.
          </p>
        ) : !notOpen && !days ? (
          <Loading>Checking which dates are free</Loading>
        ) : (
          <>
            {trouble && (
              <div className="clash" ref={told}>
                {oops}
                <div className="formActions">
                  {step === "Check-out" && (
                    <button className="line" onClick={() => open("Check-in")}>
                      Change check-in
                    </button>
                  )}
                  {otherVillas}
                </div>
              </div>
            )}
            {!clash && (
              <p>
                {notOpen
                  ? "This villa is not open for online booking yet. Choose the dates you would like and send us a request."
                  : step === "Check-in"
                    ? p.dayPrice != null
                      ? "Crossed-out dates are fully booked. On dates with a dot only couple rooms are free."
                      : "Crossed-out nights are already taken."
                    : "Choose the day you leave." +
                      (p.dayPrice != null
                        ? " For a couple room by the day, choose the same date."
                        : "") +
                      (p.minNights > 1
                        ? " The shortest stay is " +
                          plural(p.minNights, "night") +
                          "."
                        : "")}
              </p>
            )}
          </>
        )}
        <button
          className="primary"
          disabled={!a || !b || !!clash}
          onClick={() => member(undecided ? "Accommodation" : "Guests")}
        >
          Continue
        </button>
      </>
    );
  else if (step === "Guests") {
    const limit = !p
      ? 50
      : visit
        ? roomMost(p) * p.rooms.length
        : Math.max(
            p.wholeBookingEnabled ? wholeStay(p, stayNights).most : 0,
            p.roomBookingEnabled
              ? p.rooms.reduce((n, r) => n + r.capacity, 0)
              : 0,
          );
    const included = p && wholeStay(p, stayNights).guests;
    // For all chosen nights together, as the price will name it
    const more =
      p && !visit && p.wholeBookingEnabled
        ? stayNights.reduce(
            (sum, d) =>
              sum +
              extraGuests(p, nightOf(p, weekday(d) || 7).guests, ad, ch).price,
            0,
          )
        : 0;
    body = (
      <>
        <Stepper
          label="Adults"
          value={ad}
          change={adult}
          min={1}
          max={limit - ch}
        />
        <Stepper label="Children" value={ch} change={child} max={limit - ad} />
        {more > 0 && (
          <div className="row">
            {plural(extraGuests(p, included, ad, ch).count, "extra guest")},{" "}
            {plural(stayNights.length, "night")}
            <strong>{rupees(more)}</strong>
          </div>
        )}
        {visit
          ? roomRule
          : p && (
              <p>
                {p.wholeBookingEnabled && (
                  <>
                    {stayNights.length
                      ? `The entire villa is for ${plural(included, "guest")} on these nights. `
                      : `Entire villa: ${guestsIncluded(p)}. `}
                    One guest pays the same price.{" "}
                    {extra &&
                      limit > included &&
                      `Each extra guest costs ${extra} a night. `}
                  </>
                )}
                {v.name} takes up to {plural(limit, "guest")}. For a larger
                group, please <a href="/contact">contact us</a>.
              </p>
            )}
        <button className="primary" onClick={next}>
          Continue
        </button>
      </>
    );
  } else if (step === "Accommodation")
    body = notOpen ? (
      <>
        {summary}
        <p>This villa is not open for online booking yet.</p>
        <button className="primary" onClick={() => open("Guest details")}>
          Send a request
        </button>
      </>
    ) : !a || !b ? (
      <button className="primary" onClick={next}>
        Choose dates
      </button>
    ) : (
      <>
        <Notice>{notice}</Notice>
        {summary}
        <Notice error={nights.error} />
        {!p || !days ? (
          !nights.error && <Loading>Checking what is free</Loading>
        ) : undecided ? (
          <>
            {trouble && oops}
            <button
              type="button"
              className="choice"
              disabled={!stayNights.length || !!full}
              onClick={() => {
                tell("");
                setKind("VILLA");
                open("Guests");
              }}
            >
              <img src={photo(v.photos[0])} alt="" />
              <span>
                Entire villa
                <small>
                  {nightly(wholeStay(p, stayNights))} a night for{" "}
                  {plural(wholeStay(p, stayNights).guests, "guest")}
                  {extra && `, each extra guest ${extra}`}
                </small>
                <small>
                  {full
                    ? roomsLeft
                      ? `Not every room is free on ${date(full)}`
                      : "Already booked for these dates"
                    : stayNights.length
                      ? timesText(p)
                      : "To stay the night, choose a later check-out"}
                </small>
              </span>
              <ArrowRight />
            </button>
            <button
              type="button"
              className="choice"
              disabled={!coupleFree}
              onClick={() => {
                tell("");
                setKind("COUPLE");
                if (ad + ch > roomMost(p) * p.rooms.length) {
                  adult(2);
                  child(0);
                }
              }}
            >
              <img src={photo(v.rooms[0])} alt="" />
              <span>
                Couple room (1BHK)
                <small>
                  {rupees(p.dayPrice)} a room for {plural(p.dayGuests, "guest")}
                  , day only
                  {extra &&
                    roomMost(p) > p.dayGuests &&
                    `, each extra guest ${extra}`}
                </small>
                <small>
                  {coupleFree
                    ? `${date(a)}, ${visitHours(p)}`
                    : "Already booked on this day"}
                </small>
              </span>
              <ArrowRight />
            </button>
          </>
        ) : (
          <>
            {!(wholeFree && !visit) &&
              !(free.length && (visit || p.roomBookingEnabled)) && (
                <>
                  {oops}
                  {otherVillas}
                </>
              )}
            <fieldset className="stayChoice">
              <legend>
                {visit ? "Choose your rooms" : "Choose your stay"}
              </legend>
              {!visit && p.wholeBookingEnabled && (
                <label className={"check" + (wholeFree ? "" : " off")}>
                  <input
                    type={p.roomBookingEnabled ? "radio" : "checkbox"}
                    name="whole"
                    disabled={!wholeFree}
                    checked={whole === true && wholeFree}
                    onChange={() => setWhole(true)}
                  />
                  <span>
                    Entire villa
                    <small>
                      {wholeFree
                        ? `${plural(wholeStay(p, stayNights).guests, "guest")} included · ${nightly(wholeStay(p, stayNights))} a night`
                        : "Already booked for these dates"}
                    </small>
                  </span>
                </label>
              )}
              {(visit || p.roomBookingEnabled) &&
                p.rooms.map((r) => {
                  const ok = free.some((x) => x.id === r.id);
                  const number = Number(r.name.match(/\d+$/)?.[0]),
                    photos = v.bedrooms?.[number - 1];
                  return (
                    <div key={r.id} className="roomChoice">
                      <label className={"check" + (ok ? "" : " off")}>
                        <input
                          type="checkbox"
                          disabled={!ok}
                          checked={!entire && chosen.includes(r.id)}
                          onChange={(e) => {
                            if (!visit) setWhole(false);
                            setRooms(
                              e.target.checked
                                ? [...chosen, r.id]
                                : chosen.filter((id) => id !== r.id),
                            );
                          }}
                        />
                        <span>
                          {r.name}
                          <small>
                            {!ok
                              ? visit
                                ? "Already booked on this day"
                                : "Already booked for these dates"
                              : visit
                                ? `${plural(p.dayGuests, "guest")} included · ${rupees(p.dayPrice)} for the day`
                                : `Up to ${r.capacity} guests · from ${rupees(r.weekdayPrice)} a night`}
                          </small>
                          {r.description && (
                            <span className="hint">{r.description}</span>
                          )}
                        </span>
                      </label>
                      {photos && (
                        <button
                          type="button"
                          aria-label={"View room: " + r.name}
                          onClick={() =>
                            view({
                              photos,
                              text: [
                                r.name,
                                number === v.similar
                                  ? "Photos of a similar bedroom in " + v.name
                                  : v.name,
                              ],
                            })
                          }
                        >
                          <img src={photo(["gallery/" + photos[0]])} alt="" />
                          View room
                        </button>
                      )}
                    </div>
                  );
                })}
            </fieldset>
            {viewed && <RoomView {...viewed} close={() => view(null)} />}
            {visit && free.length > 0 && (
              <>
                <Stepper
                  label="Adults"
                  value={ad}
                  change={adult}
                  min={1}
                  max={roomMost(p) * (chosen.length || free.length) - ch}
                />
                <Stepper
                  label="Children"
                  value={ch}
                  change={child}
                  max={roomMost(p) * (chosen.length || free.length) - ad}
                />
                {roomRule}
              </>
            )}
            {stay && p.addons.length > 0 && (
              <details>
                <summary>Add extras</summary>
                {p.addons.map((x) => (
                  <Stepper
                    key={x.id}
                    label={
                      x.name +
                      " · " +
                      rupees(x.price) +
                      " " +
                      charge[x.chargeType]
                    }
                    value={extras[x.id] || 0}
                    change={(n) => setExtras({ ...extras, [x.id]: n })}
                  />
                ))}
              </details>
            )}
            {!stay ? null : quoted.error ? (
              <>
                <Notice error={quoted.error} />
                <button className="line" onClick={quoted.reload}>
                  Try again
                </button>
              </>
            ) : !quote ? (
              <Loading>Working out the price</Loading>
            ) : !quote.available ? (
              <Notice>
                Oops! This is already booked. Try a different date, villa or
                room.
              </Notice>
            ) : (
              <PriceLines quote={quote.quote} />
            )}
          </>
        )}
        <div className="formActions">
          <button className="line" onClick={() => open("Check-in")}>
            Change dates
          </button>
          {undecided ? (
            otherVillas
          ) : (
            <>
              {p?.dayPrice != null && (
                <button className="line" onClick={() => setKind("")}>
                  Change stay
                </button>
              )}
              {!visit && (
                <button className="line" onClick={() => open("Guests")}>
                  Edit guests
                </button>
              )}
              <button
                className="primary"
                disabled={!quote?.available}
                onClick={() => {
                  tell("");
                  keep(stay);
                  open("Guest details");
                }}
              >
                Continue
              </button>
            </>
          )}
        </div>
      </>
    );
  else if (step === "Guest details") {
    const signedIn = !!session.profile;
    body =
      account && session.loading ? (
        <Loading />
      ) : account && session.error ? (
        <>
          <Notice error={session.error} />
          <button className="line" onClick={loadProfile}>
            Try again
          </button>
        </>
      ) : account && !signedIn ? (
        <>
          <p>
            {authMode === "Register"
              ? "Create an account to keep all your bookings in one place."
              : "Sign in so that you can see and change this booking later."}
          </p>
          <AuthForm mode={authMode} setMode={setAuthMode} />
        </>
      ) : (
        <>
          {summary}
          {p && priced && <p>{describe(p, priced)}</p>}
          {!notOpen &&
            (quoted.error ? (
              <>
                <Notice error={quoted.error} />
                <button className="line" onClick={quoted.reload}>
                  Try again
                </button>
              </>
            ) : !quote ? (
              <Loading>Checking the price once more</Loading>
            ) : (
              <PriceLines quote={quote.quote}>
                {quote.quote.advanceDue < quote.quote.total && (
                  <p>
                    {online
                      ? `You can pay ${rupees(quote.quote.advanceDue)} now and the rest later.`
                      : `Advance to confirm the booking: ${rupees(quote.quote.advanceDue)}. You pay the rest later.`}
                  </p>
                )}
                {quote.quote.securityDeposit > 0 && (
                  <p>
                    A refundable deposit of{" "}
                    {rupees(quote.quote.securityDeposit)} is taken at the villa.
                  </p>
                )}
              </PriceLines>
            ))}
          {p && (
            <details>
              <summary>Cancellation and house rules</summary>
              <Rules villa={p} />
            </details>
          )}
          <Form
            key={session.profile?.id || "visitor"}
            value={
              info || {
                fullName: session.profile?.fullName,
                phone: session.profile?.phone,
                email: session.profile?.email,
              }
            }
            fields={[
              {
                name: "fullName",
                label: "Full name",
                required: true,
                max: 120,
                pattern: ".*\\S.*",
                wide: true,
                autoComplete: "name",
              },
              // The email of a signed-in guest is known
              ...(signedIn
                ? []
                : [
                    {
                      name: "email",
                      label: "Email",
                      type: "email",
                      required: true,
                      max: 200,
                      wide: true,
                      autoComplete: "email",
                    },
                  ]),
              {
                name: "phone",
                label: "Phone",
                type: "tel",
                required: true,
                pattern: PHONE,
                title: "7 to 20 digits. You can start with + and use spaces.",
                wide: true,
                autoComplete: "tel",
              },
              {
                name: "requests",
                label: "Special requests (optional)",
                type: "area",
                rows: 3,
                max: 1000,
                empty: "",
              },
            ]}
            submit="Submit"
            ready={notOpen || !!quote?.available}
            onSubmit={(values) => {
              const who = {
                ...values,
                email: signedIn ? session.profile.email : values.email,
              };
              save(who);
              tell("");
              return (online ? reserve : sendRequest)(who);
            }}
          >
            <button
              type="button"
              className="line"
              onClick={() => open(notOpen ? "Check-in" : "Accommodation")}
            >
              Back
            </button>
          </Form>
          <Accept doing="booking" />
          <div className="clash" ref={told}>
            <Notice>{notice}</Notice>
            {quote && !quote.available && (
              <Notice>
                These rooms have just been taken. Go back to change your choice.
              </Notice>
            )}
            <Notice error={act.error} />
            {act.error?.code === "TOO_MANY_HOLDS" && (
              <a className="line" href="/account#upcoming">
                Open my bookings
              </a>
            )}
          </div>
          {!online && (
            <p>
              {notOpen
                ? "We will check these dates and reply by email."
                : "Online booking is not switched on yet. Send us your request and we will confirm it by email."}{" "}
              Nothing is reserved until we do.
            </p>
          )}
        </>
      );
  }
  return {
    book,
    panel,
    body,
    villa: p,
    loading: villa.loading,
    notOpen,
    chosen: v,
  };
}

const charge = {
  PER_STAY: "per stay",
  PER_NIGHT: "a night",
  PER_GUEST: "per guest",
  PER_GUEST_NIGHT: "per guest, per night",
};
/** "₹13,000 to ₹20,000" */
const nightly = ({ low, high }) =>
  rupees(low) + (high > low ? " to " + rupees(high) : "");
const describe = (p, stay) =>
  stay.mode === "WHOLE"
    ? "Entire villa"
    : (stay.mode === "DAY" ? "By the day: " : "") +
      p.rooms
        .filter((r) => stay.roomIds.includes(r.id))
        .map((r) => r.name)
        .join(", ");

function Rules({ villa }) {
  return (
    <>
      {villa.checkInTime && <p>{timesText(villa)}</p>}
      <p>{cancelling}</p>
      {villa.houseRules && <p className="lines">{villa.houseRules}</p>}
    </>
  );
}

export function BookingSummary({ booking: b }) {
  return (
    <Facts
      rows={[
        ["Booking", b.reference],
        ["Villa", b.propertyName],
        ["Stay", b.mode === "WHOLE" ? "Entire villa" : b.roomNames?.join(", ")],
        ["Dates", stayDates(b)],
        b.mode === "DAY" && b.dayFrom ? ["Hours", visitHours(b)] : [],
        ["Guests", guestsText(b.adults, b.children)],
        ["Total", rupees(b.total)],
        b.paid > 0 ? ["Paid", rupees(b.paid)] : [],
        b.paid > 0 && b.balance > 0 ? ["Balance", rupees(b.balance)] : [],
      ].filter((x) => x.length)}
    />
  );
}

function Confirmed({ booking }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Notice good>
        Your stay is confirmed. {brand} has sent the details to{" "}
        {booking.guestEmail}.
      </Notice>
      <BookingSummary booking={booking} />
      <Notice error={error} />
      <div className="formActions">
        <button
          className="line"
          disabled={busy}
          onClick={() =>
            run(() =>
              download(
                "/api/bookings/" + booking.id + "/voucher.pdf",
                "voucher.pdf",
              ),
            )
          }
        >
          Download voucher
        </button>
        <a className="primary" href={"/account#booking/" + booking.id}>
          View booking
        </a>
      </div>
    </>
  );
}
