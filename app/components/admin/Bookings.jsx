import { useEffect, useState } from "react";
import { api, download, query } from "../../lib/api";
import {
  addDays,
  clock,
  date,
  guestsText,
  label,
  moment,
  nightsBetween,
  over,
  PHONE,
  plural,
  rupees,
  stayDates,
  today,
} from "../../lib/format";
import { visitHours } from "../../lib/villas";
import { useDesk, VillaSelect } from "../Admin";
import { BookingSummary } from "../Booking";
import {
  Facts,
  Form,
  Loaded,
  Loading,
  Modal,
  Notice,
  PriceLines,
  Stepper,
  Table,
  useAction,
  useLoad,
} from "../ui";

const statuses = [
  "HELD",
  "CONFIRMED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "CANCELLED",
  "EXPIRED",
  "NO_SHOW",
];
const ended = ["CANCELLED", "EXPIRED", "NO_SHOW"];
/** Full or advance payment, as Razorpay or the desk reported it. */
const paymentName = (b) =>
  ({ PAID: "Full payment received", ADVANCE: "Advance received" })[
    b.paymentStatus
  ] || label(b.paymentStatus);
const arrival = (b) =>
  date(b.checkIn) + ", " + clock(b.mode === "DAY" ? b.dayFrom : b.checkInTime);
const departure = (b) =>
  date(b.checkOut) +
  ", " +
  clock(b.mode === "DAY" ? b.dayUntil : b.checkOutTime);

/** The day, and the time under it. */
const inTwo = (text) => {
  const at = text.lastIndexOf(", ");
  return (
    <>
      {text.slice(0, at)} <small>{text.slice(at + 2)}</small>
    </>
  );
};

/** What is booked, when the guests come and leave, and what they have paid. */
export function Stays({ rows, open }) {
  return (
    <Table
      className="stays"
      rows={rows}
      open={(b) => open(b.id)}
      columns={[
        ["Booking", (b) => b.reference],
        [
          "Booked on",
          (b) => (
            <>
              {inTwo(moment(b.createdAt))}
              <small>{label(b.source)}</small>
            </>
          ),
        ],
        [
          "Guest",
          (b) => (
            <>
              {b.guestName}
              <small>{plural(b.adults + b.children, "guest")}</small>
              {b.guestPhone && <small>{b.guestPhone}</small>}
            </>
          ),
        ],
        [
          "Villa",
          (b) => (
            <>
              {b.propertyName}
              <small>
                {b.mode === "WHOLE" ? "Entire villa" : b.roomNames?.join(", ")}
                {b.mode === "DAY" && " · day visit"}
              </small>
            </>
          ),
        ],
        ["Check-in", (b) => inTwo(arrival(b))],
        ["Check-out", (b) => inTwo(departure(b))],
        [
          "Status",
          (b) => (
            <span className={"state " + b.status.toLowerCase()}>
              {label(b.status)}
            </span>
          ),
        ],
        [
          "Payment",
          (b) =>
            ended.includes(b.status) && !b.paid ? (
              "–"
            ) : (
              <span className={"payState " + b.paymentStatus.toLowerCase()}>
                <strong>{paymentName(b)}</strong>
                {b.paid > 0 && (
                  <small>
                    {rupees(b.paid)} by {b.paidBy?.map(label).join(" and ")},{" "}
                    {moment(b.paidAt)}
                  </small>
                )}
                {b.balance > 0 && <small>{rupees(b.balance)} to be paid</small>}
              </span>
            ),
        ],
        ["Total", (b) => rupees(b.total)],
      ]}
    />
  );
}

const pick = (name, codes) => [["", name], ...codes.map((c) => [c, label(c)])];

export function AdminBookings({ id, open }) {
  const { can } = useDesk();
  const [filter, set] = useState({
      q: "",
      propertyId: "",
      status: "",
      paymentStatus: "",
      stayFrom: "",
      stayTo: "",
    }),
    [page, turn] = useState(0);
  const found = useLoad(
    (signal) =>
      id
        ? undefined
        : api("/api/admin/bookings" + query({ ...filter, page }), { signal }),
    [JSON.stringify(filter), page, id],
  );
  if (id === "new") return <NewBooking open={open} />;
  if (id?.startsWith("request-"))
    return <RequestedBooking key={id} id={id.slice(8)} open={open} />;
  if (id) return <BookingDesk key={id} id={id} open={open} />;
  const change = (part) => {
    turn(0);
    set({ ...filter, ...part });
  };
  return (
    <>
      <form
        className="filterBar"
        onSubmit={(e) => {
          e.preventDefault();
          change({ q: e.currentTarget.q.value });
        }}
      >
        <input
          type="search"
          name="q"
          aria-label="Search bookings"
          placeholder="Reference, name, email or phone"
          maxLength={100}
          onChange={(e) => e.target.value === "" && change({ q: "" })}
        />
        <VillaSelect
          value={filter.propertyId}
          change={(propertyId) => change({ propertyId })}
        />
        <Options
          name="Status"
          options={pick("Any status", statuses)}
          change={(status) => change({ status })}
        />
        <Options
          name="Payment"
          options={pick("Any payment", ["PENDING", "ADVANCE", "PAID"])}
          change={(paymentStatus) => change({ paymentStatus })}
        />
        <label>
          Staying from
          <input
            type="date"
            onChange={(e) => change({ stayFrom: e.target.value })}
          />
        </label>
        <label>
          to
          <input
            type="date"
            onChange={(e) => change({ stayTo: e.target.value })}
          />
        </label>
        <button className="line">Search</button>
        {can("MANAGE_BOOKINGS") && (
          <button type="button" className="primary" onClick={() => open("new")}>
            New booking
          </button>
        )}
      </form>
      <Loaded from={found}>
        {(r) =>
          r.items.length === 0 ? (
            <p>No bookings match.</p>
          ) : (
            <>
              <Stays rows={r.items} open={open} />
              <Pager
                page={page}
                size={r.pageSize}
                total={r.total}
                turn={turn}
              />
            </>
          )
        }
      </Loaded>
    </>
  );
}

export const Options = ({ name, options, change, value }) => (
  <select
    aria-label={name}
    value={value}
    onChange={(e) => change(e.target.value)}
  >
    {options.map(([id, text]) => (
      <option key={id} value={id}>
        {text}
      </option>
    ))}
  </select>
);

const Pager = ({ page, size, total, turn }) => (
  <div className="row">
    <button
      className="line"
      disabled={page === 0}
      onClick={() => turn(page - 1)}
    >
      Newer
    </button>
    {page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}
    <button
      className="line"
      disabled={(page + 1) * size >= total}
      onClick={() => turn(page + 1)}
    >
      Older
    </button>
  </div>
);

/** Dates, rooms, guests and extras with a live staff price. Reports the stay and its price upwards. */
function StayPicker({ initial, fixedVilla, change }) {
  const { villas } = useDesk();
  const [s, set] = useState(
    initial || {
      propertyId: villas.find((v) => v.status === "ACTIVE")?.id || "",
      mode: "WHOLE",
      roomIds: [],
      checkIn: today(),
      checkOut: addDays(today(), 1),
      adults: 2,
      children: 0,
      extras: {},
      couponCode: "",
      nonRefundable: false,
    },
  );
  const villa = useLoad(
    (signal) =>
      s.propertyId
        ? api("/api/admin/properties/" + s.propertyId, { signal })
        : undefined,
    [s.propertyId],
  );
  const p = villa.data?.id === s.propertyId ? villa.data : null;
  const ready =
    p &&
    s.checkIn &&
    (s.mode === "DAY" || s.checkOut > s.checkIn) &&
    (s.mode === "WHOLE" || s.roomIds.length > 0);
  const { extras, ...rest } = s;
  const stay = ready && {
    ...rest,
    roomIds: s.mode === "WHOLE" ? [] : s.roomIds,
    checkOut: s.mode === "DAY" ? s.checkIn : s.checkOut,
    couponCode: s.couponCode || null,
    addons: Object.entries(extras)
      .filter(([, n]) => n > 0)
      .map(([id, quantity]) => ({ id, quantity })),
  };
  const key = JSON.stringify(stay);
  const priced = useLoad(
    async (signal) => {
      if (!stay) return undefined;
      await new Promise((r) => setTimeout(r, 300));
      signal.throwIfAborted();
      return {
        key,
        quote: await api("/api/admin/bookings/quote", {
          method: "POST",
          body: stay,
          signal,
        }),
      };
    },
    [key],
  );
  const quote =
    !priced.loading && !priced.error && priced.data?.key === key
      ? priced.data.quote
      : null;
  useEffect(() => {
    change(quote ? { stay, quote } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote]);
  const put = (part) => set({ ...s, ...part });
  if (!villas.length) return <p>Add a villa first.</p>;
  return (
    <>
      {!fixedVilla && (
        <label>
          Villa
          <VillaSelect
            all={s.propertyId ? null : "Choose a villa"}
            value={s.propertyId}
            change={(propertyId) =>
              put({ propertyId, mode: "WHOLE", roomIds: [], extras: {} })
            }
          />
        </label>
      )}
      <div className="fields">
        <label>
          Check-in
          <input
            type="date"
            value={s.checkIn}
            onChange={(e) => put({ checkIn: e.target.value })}
          />
        </label>
        {s.mode !== "DAY" && (
          <label>
            Check-out
            <input
              type="date"
              value={s.checkOut}
              min={s.checkIn && addDays(s.checkIn, 1)}
              onChange={(e) => put({ checkOut: e.target.value })}
            />
          </label>
        )}
      </div>
      <Loaded from={villa}>
        {() =>
          !p ? (
            <Loading />
          ) : (
            <>
              <fieldset className="stayChoice">
                <legend>Rooms</legend>
                {p.wholeBookingEnabled && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={s.mode === "WHOLE"}
                      onChange={(e) =>
                        put({ mode: e.target.checked ? "WHOLE" : "ROOMS" })
                      }
                    />
                    <span>Entire villa</span>
                  </label>
                )}
                {p.dayPrice !== null && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={s.mode === "DAY"}
                      onChange={(e) =>
                        put(
                          e.target.checked
                            ? { mode: "DAY" }
                            : {
                                mode: "WHOLE",
                                checkOut:
                                  s.checkOut > s.checkIn
                                    ? s.checkOut
                                    : addDays(s.checkIn, 1),
                              },
                        )
                      }
                    />
                    <span>
                      Day visit, {visitHours(p)}
                      <small>{rupees(p.dayPrice)} a room</small>
                    </span>
                  </label>
                )}
                {(p.roomBookingEnabled || s.mode === "DAY") &&
                  p.rooms
                    .filter((r) => r.status === "ACTIVE")
                    .map((r) => (
                      <label key={r.id} className="check">
                        <input
                          type="checkbox"
                          checked={
                            s.mode !== "WHOLE" && s.roomIds.includes(r.id)
                          }
                          onChange={(e) =>
                            put({
                              mode: s.mode === "DAY" ? "DAY" : "ROOMS",
                              roomIds: e.target.checked
                                ? [
                                    ...(s.mode === "WHOLE" ? [] : s.roomIds),
                                    r.id,
                                  ]
                                : s.roomIds.filter((x) => x !== r.id),
                            })
                          }
                        />
                        <span>{r.name}</span>
                      </label>
                    ))}
              </fieldset>
              <Stepper
                label="Adults"
                value={s.adults}
                min={1}
                max={200}
                change={(adults) => put({ adults })}
              />
              <Stepper
                label="Children"
                value={s.children}
                max={200}
                change={(children) => put({ children })}
              />
              {p.addons
                .filter((x) => x.active)
                .map((x) => (
                  <Stepper
                    key={x.id}
                    label={x.name}
                    value={extras[x.id] || 0}
                    change={(n) => put({ extras: { ...extras, [x.id]: n } })}
                  />
                ))}
            </>
          )
        }
      </Loaded>
      {priced.error ? (
        <Notice error={priced.error} />
      ) : quote ? (
        <PriceLines quote={quote} />
      ) : (
        ready && <Loading>Working out the price</Loading>
      )}
    </>
  );
}

const agreed = (can) =>
  can("EDIT_PRICES")
    ? [
        {
          name: "agreedTotal",
          label: "Agreed total in ₹ (optional)",
          type: "money",
          hint: "Leave empty to use the price above",
        },
      ]
    : [];

const MONTHS = "janfebmaraprmayjunjulaugsepoctnovdec";
/** The form for a guest's request, read from the words it was sent with (sendRequest in Booking.jsx). Staff can change all of it. */
function askedFor(enquiry, villa) {
  const text = enquiry.messages[0]?.body || "",
    [, people = "", rooms = ""] = text.split("\n"),
    line = (name) => text.match(new RegExp(`^${name}: (.*)$`, "m"))?.[1] || "",
    count = (word) => +(people.match(new RegExp(`(\\d+) ${word}`))?.[1] || 0);
  const [checkIn = today(), until] = [
    ...enquiry.subject.matchAll(/(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})/gi),
  ]
    .map(([, d, month, y]) => {
      const m = MONTHS.indexOf(month.toLowerCase()) / 3 + 1;
      return `${y}-${String(m).padStart(2, "0")}-${d.padStart(2, "0")}`;
    })
    .filter((day) => !isNaN(Date.parse(day)));
  const day = enquiry.subject.includes("day visit on"),
    roomIds = (villa?.rooms || [])
      .filter((r) =>
        rooms
          .replace(/, shown price .*/, "")
          .replace("By the day: ", "")
          .split(", ")
          .includes(r.name),
      )
      .map((r) => r.id);
  return {
    id: enquiry.id,
    words: text,
    stay: {
      propertyId: villa?.id || "",
      mode: day ? "DAY" : roomIds.length ? "ROOMS" : "WHOLE",
      roomIds,
      checkIn,
      checkOut: until || addDays(checkIn, 1),
      adults: Math.max(1, count("adult")),
      children: count("child"),
      extras: {},
      couponCode: "",
      nonRefundable: false,
    },
    guest: {
      guestName: enquiry.name,
      guestEmail: enquiry.email,
      guestPhone: line("Phone"),
      specialRequests: text.split("\nRequests: ")[1] || "",
    },
  };
}

function RequestedBooking({ id, open }) {
  const loaded = useLoad(async (signal) => {
    const e = await api("/api/admin/enquiries/" + id, { signal });
    return askedFor(
      e,
      e.propertyId &&
        (await api("/api/admin/properties/" + e.propertyId, { signal })),
    );
  }, []);
  return (
    <Loaded from={loaded}>
      {(asked) => <NewBooking open={open} asked={asked} />}
    </Loaded>
  );
}

/** @param asked the request of a guest that becomes a booking; without it the desk starts from nothing */
function NewBooking({ open, asked }) {
  const { can } = useDesk(),
    [picked, set] = useState(null);
  return (
    <>
      <button className="line" onClick={() => open()}>
        All bookings
      </button>
      {asked && <p className="lines">{asked.words}</p>}
      <StayPicker initial={asked?.stay} change={set} />
      <Form
        value={asked?.guest}
        fields={[
          ...(asked
            ? []
            : [
                {
                  name: "source",
                  label: "How did they book?",
                  type: "select",
                  options: [
                    ["PHONE", "Call"],
                    ["WALK_IN", "Walk-in"],
                    ["EXTERNAL", "Another website or agent"],
                  ],
                  default: "PHONE",
                },
              ]),
          {
            name: "guestName",
            label: "Guest name",
            required: true,
            max: 120,
            pattern: ".*\\S.*",
          },
          {
            name: "guestEmail",
            label: "Email (optional)",
            type: "email",
            max: 200,
          },
          {
            name: "guestPhone",
            label: "Phone (optional)",
            type: "tel",
            pattern: PHONE,
            title: "7 to 20 digits. You can start with + and use spaces.",
            empty: "",
          },
          ...agreed(can),
          {
            name: "specialRequests",
            label: "Notes",
            type: "area",
            rows: 2,
            max: 1000,
            empty: "",
          },
        ]}
        submit="Confirm booking"
        onSubmit={async (v) => {
          if (!picked)
            throw new Error(
              "Choose the dates and rooms first, and wait for the price.",
            );
          const made = await api("/api/admin/bookings", {
            method: "POST",
            body: {
              source: "PHONE", // the backend knows that a request came from the website
              ...v,
              agreedTotal: v.agreedTotal ?? null,
              stay: picked.stay,
              enquiryId: asked?.id,
            },
          });
          open(made.id);
        }}
      />
    </>
  );
}

function BookingDesk({ id, open }) {
  const { can, go } = useDesk();
  const loaded = useLoad(
      (signal) => api("/api/admin/bookings/" + id, { signal }),
      [id],
    ),
    [box, show] = useState(""),
    act = useAction();
  const step = (path, question) => {
    if (question && !confirm(question)) return;
    act.run(async () => {
      await api(`/api/admin/bookings/${id}/${path}`, { method: "POST" });
      loaded.reload();
    });
  };
  const remove = (b) =>
    confirm(
      `Delete the booking of ${b.guestName} for good and free its dates? The guest gets no message. To tell them, cancel it instead.`,
    ) &&
    act.run(async () => {
      await api("/api/admin/bookings/" + id, { method: "DELETE" });
      open();
    });
  const done = () => {
    show("");
    loaded.reload();
  };
  const send =
    (path, method = "POST") =>
    async (body) => {
      await api(`/api/admin/bookings/${id}/${path}`, { method, body });
      done();
    };
  return (
    <>
      <button className="line" onClick={() => open()}>
        All bookings
      </button>
      <Loaded from={loaded}>
        {(b) => {
          const now = today(),
            manage = can("MANAGE_BOOKINGS"),
            active = ["CONFIRMED", "CHECKED_IN"].includes(b.status);
          const actions = [
            manage &&
              b.status === "CONFIRMED" &&
              now >= b.checkIn &&
              now < over(b) && ["Check in", () => step("check-in")],
            manage &&
              b.status === "CHECKED_IN" && [
                "Check out",
                () =>
                  step(
                    "check-out",
                    b.balance > 0
                      ? rupees(b.balance) +
                          " is still unpaid. Check out anyway?"
                      : null,
                  ),
              ],
            can("RECORD_PAYMENTS") &&
              ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(b.status) &&
              b.balance > 0 && ["Record payment", () => show("payment")],
            manage && active && ["Change booking", () => show("modify")],
            manage &&
              !["HELD", "EXPIRED"].includes(b.status) && [
                "Security deposit",
                () => show("deposit"),
              ],
            manage &&
              b.status === "CONFIRMED" &&
              now > b.checkIn && [
                "Mark as no-show",
                () =>
                  step(
                    "no-show",
                    "Mark this guest as a no-show and free the rooms?",
                  ),
              ],
            manage &&
              ["HELD", "CONFIRMED"].includes(b.status) && [
                "Cancel booking",
                () => show("cancel"),
              ],
            !["HELD", "EXPIRED"].includes(b.status) && [
              "Invoice",
              () =>
                act.run(() =>
                  download(
                    `/api/admin/bookings/${id}/invoice.pdf`,
                    "invoice.pdf",
                  ),
                ),
            ],
            can("OWNER_ONLY") && ["Delete booking", () => remove(b)],
          ].filter(Boolean);
          return (
            <>
              <Notice error={act.error} />
              <div className="filters">
                {actions.map(([name, run]) => (
                  <button key={name} disabled={act.busy} onClick={run}>
                    {name}
                  </button>
                ))}
              </div>
              <Facts
                rows={[
                  ["Status", label(b.status)],
                  ["Payment", paymentName(b)],
                  ["Check-in", arrival(b)],
                  ["Check-out", departure(b)],
                  ["Guest", b.guestName],
                  ["Email", b.guestEmail],
                  ["Phone", b.guestPhone],
                  ["Booked", moment(b.createdAt) + " · " + label(b.source)],
                  ["Requests", b.specialRequests],
                  ["Cancelled because", b.cancelReason],
                ]}
              />
              <BookingSummary booking={b} />
              <h3>Price</h3>
              <PriceLines quote={b.priceBreakdown} />
              {(b.payments.length > 0 || b.refunds.length > 0) && (
                <>
                  <h3>Payments</h3>
                  <Facts
                    rows={[
                      ...b.payments.map((x) => [
                        moment(x.capturedAt || x.createdAt),
                        `${rupees(x.amount)} · ${label(x.method)} · ${
                          x.status === "CAPTURED"
                            ? "received"
                            : x.lastError || "not completed"
                        }`,
                      ]),
                      ...b.refunds.map((x) => [
                        moment(x.createdAt),
                        `Refund ${rupees(x.amount)} · ${label(x.status)}`,
                      ]),
                    ]}
                  />
                  {b.refunds.some((x) =>
                    ["REQUESTED", "FAILED"].includes(x.status),
                  ) &&
                    can("APPROVE_REFUNDS") && (
                      <button className="line" onClick={() => go("payments")}>
                        Money to give back
                      </button>
                    )}
                </>
              )}
              {b.deposit && (
                <>
                  <h3>Security deposit</h3>
                  <Facts
                    rows={[
                      ["Collected", rupees(b.deposit.collected)],
                      ["Deducted", rupees(b.deposit.deducted)],
                      ["Reason", b.deposit.reason],
                      ["Status", label(b.deposit.status)],
                    ]}
                  />
                </>
              )}
              {b.history.length > 0 && (
                <details>
                  <summary>History</summary>
                  <Facts
                    rows={b.history.map((h) => [
                      moment(h.createdAt),
                      label(h.action) +
                        " · " +
                        (h.by || "System") +
                        (h.details?.reason ? " · " + h.details.reason : ""),
                    ])}
                  />
                </details>
              )}
              {box === "payment" && (
                <Modal title="Record payment" close={() => show("")}>
                  <Form
                    fields={[
                      {
                        name: "method",
                        label: "Paid by",
                        type: "select",
                        options: ["CASH", "UPI", "BANK_TRANSFER"].map((x) => [
                          x,
                          label(x),
                        ]),
                        default: "CASH",
                      },
                      {
                        name: "amount",
                        label: "Amount in ₹",
                        type: "money",
                        required: true,
                        min: 0.01,
                        max: b.balance / 100,
                        default: b.balance,
                      },
                      {
                        name: "reference",
                        label: "Reference (optional)",
                        max: 200,
                        wide: true,
                      },
                    ]}
                    onSubmit={send("payments")}
                  />
                </Modal>
              )}
              {box === "deposit" && (
                <Modal title="Security deposit" close={() => show("")}>
                  <Form
                    value={
                      b.deposit || {
                        collected: b.securityDeposit,
                        deducted: 0,
                        status: "HELD",
                      }
                    }
                    fields={[
                      {
                        name: "collected",
                        label: "Collected in ₹",
                        type: "money",
                        required: true,
                      },
                      {
                        name: "deducted",
                        label: "Deducted in ₹",
                        type: "money",
                        required: true,
                      },
                      {
                        name: "status",
                        label: "Status",
                        type: "select",
                        options: [
                          ["HELD", "Held"],
                          ["RETURNED", "Returned"],
                        ],
                      },
                      {
                        name: "reason",
                        label: "Reason for a deduction",
                        max: 500,
                        empty: "",
                      },
                    ]}
                    check={(v) =>
                      v.deducted > v.collected
                        ? "The deduction is more than the deposit."
                        : v.deducted > 0 && !v.reason
                          ? "Please give a reason for the deduction."
                          : ""
                    }
                    onSubmit={send("deposit", "PUT")}
                  />
                </Modal>
              )}
              {box === "cancel" && (
                <Modal title="Cancel booking" close={() => show("")}>
                  <p>
                    {b.paid > 0
                      ? `Paid ${rupees(b.paid)}. Cancelled bookings are not refunded.`
                      : "Nothing has been paid."}
                  </p>
                  <Form
                    fields={[
                      {
                        name: "reason",
                        label: "Reason",
                        type: "area",
                        rows: 2,
                        required: true,
                        max: 500,
                      },
                    ]}
                    submit="Cancel booking"
                    onSubmit={send("cancel")}
                  />
                </Modal>
              )}
              {box === "modify" && (
                <Modal title="Change booking" close={() => show("")}>
                  <Modify booking={b} done={done} />
                </Modal>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function Modify({ booking: b, done }) {
  const { can } = useDesk(),
    [picked, set] = useState(null);
  const villa = useLoad(
    (signal) => api("/api/admin/properties/" + b.propertyId, { signal }),
    [b.propertyId],
  );
  return (
    <Loaded from={villa}>
      {(p) => (
        <>
          <p>
            Now {stayDates(b)}
            {b.mode !== "DAY" &&
              ` (${plural(nightsBetween(b.checkIn, b.checkOut), "night")})`}
            , {guestsText(b.adults, b.children)}, {rupees(b.total)}. Choose any
            extras again: the price is worked out afresh.
          </p>
          <StayPicker
            fixedVilla
            change={set}
            initial={{
              propertyId: b.propertyId,
              mode: b.mode,
              roomIds:
                b.mode === "WHOLE"
                  ? []
                  : p.rooms
                      .filter((r) => b.roomNames.includes(r.name))
                      .map((r) => r.id),
              checkIn: b.checkIn,
              checkOut: b.checkOut,
              adults: b.adults,
              children: b.children,
              extras: {},
              couponCode: "",
              nonRefundable: false,
            }}
          />
          <Form
            fields={[
              ...agreed(can),
              {
                name: "reason",
                label: "Reason",
                required: true,
                max: 500,
                wide: true,
              },
            ]}
            submit="Save change"
            onSubmit={async (v) => {
              if (!picked)
                throw new Error(
                  "Choose the dates and rooms first, and wait for the price.",
                );
              await api("/api/admin/bookings/" + b.id, {
                method: "PUT",
                body: {
                  stay: picked.stay,
                  agreedTotal: v.agreedTotal ?? null,
                  reason: v.reason,
                },
              });
              done();
            }}
          />
        </>
      )}
    </Loaded>
  );
}
