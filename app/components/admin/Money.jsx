import { useState } from "react";
import { api, query } from "../../lib/api";
import {
  addDays,
  date,
  label,
  moment,
  monthStart,
  nightsBetween,
  rupees,
  today,
} from "../../lib/format";
import { Period, useDesk, VillaSelect } from "../Admin";
import { Stays } from "./Bookings";
import { Form, Loaded, Modal, Notice, Table, useAction, useLoad } from "../ui";

const thisMonth = () => ({
  from: monthStart(today()),
  to: addDays(monthStart(today(), 1), -1),
});

function change(now, before) {
  if (!before) return "";
  const percent = Math.round(((now - before) / Math.abs(before)) * 100);
  return percent === 0
    ? "same as before"
    : (percent > 0 ? "+" : "−") + Math.abs(percent) + "% on the period before";
}

const cashColumns = [
  ["Villa", (r) => r.property],
  ["Online", (r) => rupees(r.online)],
  ["Cash, UPI, bank", (r) => rupees(r.offline)],
  ["Fees", (r) => rupees(r.gatewayFees)],
  ["Refunds", (r) => rupees(r.refunds)],
  ["Expenses", (r) => rupees(r.expenses)],
  ["Left over", (r) => rupees(r.net)],
];

/** The numbers of today. Each leads to the page behind it. */
function Today({ now, go }) {
  return (
    <div className="tiles">
      {[
        ["New requests", now.newRequests, "enquiries"],
        ["New queries", now.newQueries, "queries"],
        ["Arriving today", now.arrivingToday, "bookings"],
        ["Staying now", now.inHouse, "bookings"],
        ["Checking out today", now.leavingToday, "bookings"],
        ["Coming check-ins", now.upcomingCheckIns, "availability"],
        ["Booked today", now.bookedToday, "bookings"],
        ["Still to be paid", rupees(now.pendingBalance), "payments"],
      ].map(([name, value, page]) => (
        <button
          key={name}
          className={
            ["enquiries", "queries"].includes(page) && value > 0
              ? "waiting"
              : undefined
          }
          onClick={() => go(page)}
        >
          <strong>{value}</strong>
          {name}
        </button>
      ))}
    </div>
  );
}

export function Dashboard() {
  const { villas, go, can } = useDesk(),
    [f, set] = useState({ ...thisMonth(), propertyId: "" });
  const length = nightsBetween(f.from, f.to);
  const group =
    length > 730
      ? "year"
      : length > 120
        ? "month"
        : length > 31
          ? "week"
          : "day";
  const data = useLoad(
    (signal) =>
      api("/api/admin/dashboard" + query({ ...f, group }), { signal }),
    [JSON.stringify(f)],
  );
  const coming = useLoad(
    (signal) =>
      api(
        "/api/admin/bookings" +
          query({ view: "coming", propertyId: f.propertyId }),
        { signal },
      ),
    [f.propertyId],
  );
  return (
    <>
      {data.data && <Today now={data.data.now} go={go} />}
      <h3>Guests here and coming</h3>
      <Loaded from={coming}>
        {(r) =>
          r.items.length === 0 ? (
            <p>No confirmed stays yet.</p>
          ) : (
            <Stays rows={r.items} open={(id) => go("bookings", id)} />
          )
        }
      </Loaded>
      <h3>Money</h3>
      {villas.length === 0 && (
        <>
          <p>
            Welcome. Start by adding your villas with their rooms and prices.
          </p>
          {can("OWNER_ONLY") && (
            <button className="primary" onClick={() => go("villas", "new")}>
              Add villa
            </button>
          )}
        </>
      )}
      <Period
        from={f.from}
        to={f.to}
        change={(from, to) => set({ ...f, from, to })}
      >
        <VillaSelect
          value={f.propertyId}
          change={(propertyId) => set({ ...f, propertyId })}
        />
      </Period>
      <Loaded from={data}>
        {(d) => (
          <>
            <h3>
              {date(f.from)} – {date(f.to)}
            </h3>
            {[
              ["Bookings", "bookings", String],
              ["Value of bookings", "bookingValue", rupees],
              ["Money received", "received", rupees],
              ["Refunds", "refunds", rupees],
              ["Expenses", "expenses", rupees],
              ["Left over", "net", rupees],
            ]
              .filter(([, key]) => key !== "refunds" || d.period.refunds > 0)
              .map(([name, key, show]) => (
                <div className="row" key={key}>
                  {name}
                  <span>
                    {show(d.period[key])}
                    <small>
                      {change(d.period[key], d.previousPeriod[key])}
                    </small>
                  </span>
                </div>
              ))}
            {d.trend.some((t) => t.bookings || t.received) && (
              <>
                <h3>By {group}</h3>
                <Table
                  id={(t) => t.start}
                  rows={d.trend.filter((t) => t.bookings || t.received)}
                  columns={[
                    ["From", (t) => date(t.start)],
                    ["Bookings", (t) => t.bookings],
                    ["Received", (t) => rupees(t.received)],
                  ]}
                />
              </>
            )}
            {d.cashFlow.length > 0 && (
              <>
                <h3>By villa</h3>
                <Table
                  id={(r) => r.property}
                  rows={d.cashFlow}
                  columns={cashColumns.filter(
                    ([name]) =>
                      name !== "Refunds" ||
                      d.cashFlow.some((r) => r.refunds > 0),
                  )}
                />
              </>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

export function Payments() {
  const { can, go } = useDesk(),
    [method, set] = useState(""),
    [box, show] = useState(null),
    act = useAction(),
    [said, say] = useState("");
  const refunds = useLoad(
    (signal) => api("/api/admin/refunds", { signal }),
    [],
  );
  const payments = useLoad(
    (signal) => api("/api/admin/payments" + query({ method }), { signal }),
    [method],
  );
  const decide = async (path, body) => {
    await api(`/api/admin/refunds/${box.refund.id}/${path}`, {
      method: "POST",
      body,
    });
    show(null);
    refunds.reload();
  };
  return (
    <>
      <Notice error={refunds.error} />
      {refunds.data?.length > 0 && (
        <>
          <h3>Money to give back</h3>
          <p>
            The guest paid after the reservation time had ended, or more than
            the booking costs.
          </p>
          <Table
            rows={refunds.data}
            open={(r) => go("bookings", r.bookingId)}
            columns={[
              ["Booking", (r) => r.reference],
              ["Guest", (r) => r.guestName],
              ["Amount", (r) => rupees(r.amount)],
              ["Reason", (r) => r.reason],
              [
                "Status",
                (r) =>
                  label(r.status) + (r.lastError ? ": " + r.lastError : ""),
              ],
              [
                "Decision",
                (r) =>
                  ["REQUESTED", "FAILED"].includes(r.status) &&
                  can("APPROVE_REFUNDS") ? (
                    <>
                      <button
                        className="line"
                        onClick={() => show({ kind: "approve", refund: r })}
                      >
                        {r.status === "FAILED" ? "Try again" : "Give back"}
                      </button>
                      <button
                        className="line"
                        onClick={() => show({ kind: "reject", refund: r })}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    moment(r.processedAt)
                  ),
              ],
            ]}
          />
        </>
      )}
      <h3>Payments</h3>
      <div className="filterBar">
        <select
          aria-label="Method"
          value={method}
          onChange={(e) => set(e.target.value)}
        >
          {["", "RAZORPAY", "CASH", "UPI", "BANK_TRANSFER"].map((x) => (
            <option key={x} value={x}>
              {label(x) || "Any method"}
            </option>
          ))}
        </select>
      </div>
      <Loaded from={payments} empty="No payments yet.">
        {(rows) => (
          <Table
            rows={rows}
            open={(r) => go("bookings", r.bookingId)}
            columns={[
              ["Booking", (r) => r.reference],
              ["When", (r) => moment(r.capturedAt || r.createdAt)],
              ["Amount", (r) => rupees(r.amount)],
              ["Method", (r) => label(r.method)],
              [
                "Status",
                (r) =>
                  r.status === "CAPTURED"
                    ? "Received"
                    : r.lastError || "Not completed",
              ],
              [
                "Sent to bank",
                (r) =>
                  r.method === "RAZORPAY" && r.status === "CAPTURED"
                    ? moment(r.settledAt) || "Not yet"
                    : "",
              ],
            ]}
          />
        )}
      </Loaded>
      {can("MANAGE_EXPENSES") && (
        <>
          <Notice error={act.error} />
          <Notice good>{said}</Notice>
          <form
            className="filterBar"
            onSubmit={(e) => {
              e.preventDefault();
              const month = e.currentTarget.month.value;
              say("");
              act.run(async () => {
                const r = await api(
                  "/api/admin/payments/sync-settlements?month=" + month,
                  { method: "POST" },
                );
                say(
                  r.matched +
                    " payments matched with Razorpay's bank transfers.",
                );
                payments.reload();
              });
            }}
          >
            <label>
              Month
              <input
                type="month"
                name="month"
                required
                defaultValue={today().slice(0, 7)}
                max={today().slice(0, 7)}
              />
            </label>
            <button className="line" disabled={act.busy}>
              Check bank transfers
            </button>
          </form>
        </>
      )}
      <Expenses />
      {box && (
        <Modal
          title={box.kind === "approve" ? "Give money back" : "Keep the money"}
          close={() => show(null)}
        >
          <p>
            {rupees(box.refund.amount)} to {box.refund.guestName} for{" "}
            {box.refund.reference}.
          </p>
          {box.kind === "reject" ? (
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
              submit="Keep the money"
              onSubmit={(v) => decide("reject", v)}
            />
          ) : (
            <>
              {box.refund.method === "RAZORPAY" && (
                <p>
                  Razorpay returns it to the card or account the guest paid
                  with.
                </p>
              )}
              <Form
                fields={
                  box.refund.method === "RAZORPAY"
                    ? []
                    : [
                        {
                          name: "reference",
                          label: "How was it returned?",
                          required: true,
                          max: 200,
                          wide: true,
                          hint: "For example the UPI reference, or cash",
                        },
                      ]
                }
                submit="Give money back"
                onSubmit={(v) => decide("approve", v)}
              />
            </>
          )}
        </Modal>
      )}
    </>
  );
}

const categories = [
  "MAINTENANCE",
  "ELECTRICITY",
  "STAFF",
  "CLEANING",
  "SUPPLIES",
  "MARKETING",
  "OTHER",
];
function Expenses() {
  const { can, villas } = useDesk(),
    [f, set] = useState(thisMonth),
    [adding, add] = useState(false),
    act = useAction();
  const data = useLoad(
    (signal) => api("/api/admin/expenses" + query(f), { signal }),
    [JSON.stringify(f)],
  );
  const manage = can("MANAGE_EXPENSES");
  return (
    <>
      <h3>Expenses</h3>
      <Period {...f} change={(from, to) => set({ from, to })} />
      <Notice error={act.error} />
      <Loaded from={data} empty="No expenses in this period.">
        {(rows) => (
          <Table
            rows={rows}
            columns={[
              ["Date", (r) => date(r.spentOn)],
              ["For", (r) => label(r.category)],
              ["Villa", (r) => r.propertyName || "General"],
              ["Amount", (r) => rupees(r.amount)],
              ["Note", (r) => r.note],
              ...(manage
                ? [
                    [
                      "Remove",
                      (r) => (
                        <button
                          className="line"
                          disabled={act.busy}
                          onClick={() =>
                            confirm("Remove this expense?") &&
                            act.run(async () => {
                              await api("/api/admin/expenses/" + r.id, {
                                method: "DELETE",
                              });
                              data.reload();
                            })
                          }
                        >
                          Remove
                        </button>
                      ),
                    ],
                  ]
                : []),
            ]}
          />
        )}
      </Loaded>
      {manage && (
        <button className="primary" onClick={() => add(true)}>
          Add expense
        </button>
      )}
      {adding && (
        <Modal title="Add expense" close={() => add(false)}>
          <Form
            fields={[
              {
                name: "category",
                label: "For",
                type: "select",
                options: categories.map((c) => [c, label(c)]),
              },
              {
                name: "amount",
                label: "Amount in ₹",
                type: "money",
                required: true,
                min: 0.01,
              },
              {
                name: "spentOn",
                label: "Date",
                type: "date",
                required: true,
                default: today(),
              },
              {
                name: "propertyId",
                label: "Villa",
                type: "select",
                options: [
                  ["", "General"],
                  ...villas.map((v) => [v.id, v.name]),
                ],
              },
              { name: "note", label: "Note", max: 500, wide: true, empty: "" },
            ]}
            onSubmit={async (v) => {
              await api("/api/admin/expenses", { method: "POST", body: v });
              add(false);
              data.reload();
            }}
          />
        </Modal>
      )}
    </>
  );
}
