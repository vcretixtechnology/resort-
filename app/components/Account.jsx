import { useEffect, useState } from "react";
import { brand, cancelling, list, photo } from "../data";
import { api, download } from "../lib/api";
import { setProfile, signOut, useSession } from "../lib/auth";
import {
  label,
  moment,
  PHONE,
  plural,
  REQUEST,
  rupees,
  stayDates,
  today,
} from "../lib/format";
import { siteVilla } from "../lib/villas";
import { AuthForm, NewPassword } from "./AuthForm";
import { BookingSummary } from "./Booking";
import { Payment } from "./Payment";
import {
  Facts,
  Form,
  Loaded,
  Loading,
  Logo,
  Modal,
  Notice,
  PriceLines,
  useAction,
  useHash,
  useLoad,
} from "./ui";
import { ContactDetails, useContent } from "./Visit";

const tabs = [
  ["upcoming", "Track your booking"],
  ["history", "Booking history"],
  ["messages", "Messages"],
  ["notifications", "Notifications"],
  ["profile", "Profile"],
];
const ended = ["CHECKED_OUT", "CANCELLED", "EXPIRED", "NO_SHOW"];
export const isUpcoming = (b) =>
  !ended.includes(b.status) && b.checkOut >= today();

export function Shell({ kind, title, menu, current, go, children }) {
  return (
    <main className={"work" + (kind === "Administration" ? " admin" : "")}>
      <aside>
        <Logo />
        {menu.map(([id, name]) => (
          <button key={id} aria-pressed={id === current} onClick={() => go(id)}>
            {name}
          </button>
        ))}
      </aside>
      <section>
        <small>{kind}</small>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

/** Shown in place of a page when nobody is signed in. Only guests can register or reset a password here. */
export function SignInPage({ kind }) {
  const guest = kind === "Guest account";
  const [mode, setMode] = useState("Sign in"),
    [linkError, set] = useState("");
  useEffect(() => {
    // An old or used link in a Supabase email comes back with the reason after the #
    const reason = new URLSearchParams(location.hash.slice(1)).get(
      "error_description",
    );
    if (reason)
      set("That link did not work: " + reason + ". Please ask for a new one.");
  }, []);
  return (
    <Shell
      kind={kind}
      title={mode}
      current={mode}
      go={setMode}
      menu={(guest
        ? ["Sign in", "Register", "Reset password"]
        : ["Sign in"]
      ).map((x) => [x, x])}
    >
      <Notice>{linkError}</Notice>
      {guest && mode === "Sign in" && (
        <p>Sign in with the email you booked with to track your booking.</p>
      )}
      <AuthForm mode={mode} setMode={guest ? setMode : null} />
    </Shell>
  );
}

/** Where the owner and the staff find in the admin panel what guests find here. */
const deskOf = (tab, id) =>
  "/admin" +
  ({
    booking: "#bookings/" + id,
    messages: "#enquiries",
  }[tab] || "");

export default function Account() {
  const session = useSession(),
    [[tab = "upcoming", id], go] = useHash(),
    leaving = useAction();
  const staff = session.profile && session.profile.role !== "CUSTOMER";
  useEffect(() => {
    if (staff && !session.recovering) location.replace(deskOf(tab, id));
  }, [staff, session.recovering, tab, id]);
  if (session.recovering)
    return (
      <Shell kind="Guest account" title="New password" menu={[]}>
        <NewPassword />
      </Shell>
    );
  if (session.loading || staff || (session.user && !session.profile))
    return (
      <Shell kind="Guest account" title="My account" menu={[]}>
        {session.error ? (
          <>
            <Notice error={session.error} />
            <button className="line" onClick={() => location.reload()}>
              Try again
            </button>
            <button className="line" onClick={() => leaving.run(signOut)}>
              Sign out
            </button>
          </>
        ) : (
          <Loading />
        )}
      </Shell>
    );
  if (!session.profile) return <SignInPage kind="Guest account" />;
  const open = tab === "booking" ? "upcoming" : tab;
  return (
    <Shell
      kind="Guest account"
      title={
        tab === "booking"
          ? "Booking details"
          : tabs.find(([x]) => x === tab)?.[1] || "My account"
      }
      current={open}
      go={(to) => (to === "sign-out" ? leaving.run(signOut) : go(to))}
      menu={[...tabs, ["sign-out", "Sign out"]]}
    >
      <Notice error={leaving.error} />
      {tab === "booking" ? (
        <BookingPage key={id} id={id} back={() => go("upcoming")} />
      ) : tab === "messages" ? (
        <Messages />
      ) : tab === "notifications" ? (
        <Notifications open={(b) => go("booking", b)} />
      ) : tab === "profile" ? (
        <Profile session={session} />
      ) : (
        <Bookings
          key={tab}
          past={tab === "history"}
          open={(b) => go("booking", b.id)}
          read={() => go("messages")}
        />
      )}
    </Shell>
  );
}

/** The stays of the guest and, before them, the requests that are not a booking (yet). */
function Bookings({ past, open, read }) {
  const all = useLoad(
    (signal) =>
      Promise.all([
        api("/api/bookings", { signal }),
        api("/api/enquiries", { signal }),
      ]),
    [],
  );
  return (
    <Loaded from={all}>
      {([rows, letters]) => {
        const shown = rows.filter((b) => isUpcoming(b) !== past),
          asked = letters.filter(
            (e) =>
              e.subject.startsWith(REQUEST) &&
              !e.bookingId &&
              (e.status === "RESOLVED") === past,
          );
        if (!past) shown.reverse(); // soonest first
        const requests = asked.map((e) => {
          const [villa, ...dates] = e.subject.slice(REQUEST.length).split(", "),
            slug = list.find((v) => v.name === villa)?.slug;
          return (
            <button className="choice stay" key={e.id} onClick={read}>
              {slug && <Cover slug={slug} />}
              <span>
                {villa}
                <small>{dates.join(", ")}</small>
              </span>
              <span className="state new">
                {past
                  ? "Request closed"
                  : e.messages.at(-1)?.fromStaff
                    ? "We have replied"
                    : "Waiting for our answer"}
                <small>Request sent {moment(e.createdAt)}</small>
              </span>
            </button>
          );
        });
        const stays = shown.map((b) => (
          <button className="choice stay" key={b.id} onClick={() => open(b)}>
            {siteVilla(b.propertySlug) && <Cover slug={b.propertySlug} />}
            <span>
              {b.propertyName}
              <small>{stayDates(b)}</small>
            </span>
            <span className={"state " + b.status.toLowerCase()}>
              {label(b.status)}
              {b.balance > 0 &&
                !["CANCELLED", "NO_SHOW"].includes(b.status) && (
                  <small>{rupees(b.balance)} to pay</small>
                )}
            </span>
          </button>
        ));
        return requests.length + stays.length ? (
          <>
            {requests}
            {stays}
          </>
        ) : (
          <>
            <p>
              {past
                ? "Completed and cancelled stays appear here."
                : "You have no booking yet. It appears here as soon as you book."}
            </p>
            {!past && (
              <a className="line" href="/villas">
                Explore our villas
              </a>
            )}
          </>
        );
      }}
    </Loaded>
  );
}
const Cover = ({ slug }) => (
  <img src={photo(siteVilla(slug).photos[0])} alt="" />
);

function BookingPage({ id, back }) {
  const loaded = useLoad(
      (signal) => api("/api/bookings/" + id, { signal }),
      [id],
    ),
    [latest, set] = useState(null),
    [box, show] = useState(""),
    [said, say] = useState(""),
    content = useContent(),
    act = useAction();
  useEffect(() => set(loaded.data || null), [loaded.data]);
  const file = (kind) =>
    act.run(() => download(`/api/bookings/${id}/${kind}.pdf`, kind + ".pdf"));
  return (
    <>
      <button className="line" onClick={back}>
        All stays
      </button>
      <Loaded from={{ ...loaded, data: latest }}>
        {(b) => (
          <>
            <Notice good>{said}</Notice>
            <Facts rows={[["Status", label(b.status)]]} />
            <BookingSummary booking={b} />
            {(b.status === "HELD" ||
              (["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(b.status) &&
                b.balance > 0)) && <Payment booking={b} changed={set} />}
            {b.status === "EXPIRED" && (
              <p>
                This reservation ran out before it was paid, so the rooms were
                released.
              </p>
            )}
            <Notice error={act.error} />
            <div className="filters">
              {["CONFIRMED", "CHECKED_IN"].includes(b.status) && (
                <button disabled={act.busy} onClick={() => file("voucher")}>
                  Download voucher
                </button>
              )}
              {!["HELD", "EXPIRED"].includes(b.status) && (
                <button disabled={act.busy} onClick={() => file("invoice")}>
                  Download invoice
                </button>
              )}
              {["CONFIRMED", "CHECKED_IN"].includes(b.status) && (
                <button onClick={() => show("change")}>Ask for a change</button>
              )}
              {["HELD", "CONFIRMED"].includes(b.status) &&
                b.checkIn >= today() && (
                  <button onClick={() => show("cancel")}>Cancel booking</button>
                )}
              {b.status === "CHECKED_OUT" && !said && (
                <button onClick={() => show("review")}>Write a review</button>
              )}
            </div>
            <details>
              <summary>Price details</summary>
              <PriceLines quote={b.priceBreakdown} />
            </details>
            {(b.payments.some((x) => x.status === "CAPTURED") ||
              b.refunds.length > 0) && (
              <details>
                <summary>
                  {b.refunds.length ? "Payments and refunds" : "Payments"}
                </summary>
                <Facts
                  rows={[
                    ...b.payments
                      .filter((x) => x.status === "CAPTURED")
                      .map((x) => [
                        moment(x.capturedAt),
                        rupees(x.amount) + " · " + label(x.method),
                      ]),
                    ...b.refunds.map((x) => [
                      moment(x.createdAt),
                      "Refund " +
                        rupees(x.amount) +
                        " · " +
                        refundState[x.status],
                    ]),
                  ]}
                />
              </details>
            )}
            {box === "cancel" && (
              <Modal title="Cancel booking" close={() => show("")}>
                {b.status === "HELD" ? (
                  <CancelForm
                    booking={b}
                    done={(text) => {
                      show("");
                      say(text);
                      loaded.reload();
                    }}
                  />
                ) : (
                  <>
                    <p>{cancelling}</p>
                    <p>Your booking number is {b.reference}.</p>
                    <ContactDetails saved={content.contact} />
                  </>
                )}
              </Modal>
            )}
            {box === "change" && (
              <Modal title="Ask for a change" close={() => show("")}>
                <Form
                  fields={[
                    {
                      name: "message",
                      label: "What would you like to change?",
                      type: "area",
                      required: true,
                      max: 3000,
                      hint: "For example new dates, another room or more guests",
                    },
                  ]}
                  submit="Send"
                  onSubmit={async (v) => {
                    await api(`/api/bookings/${id}/requests`, {
                      method: "POST",
                      body: { type: "MODIFICATION", message: v.message },
                    });
                    show("");
                    say(
                      "We have your request. The answer will appear under Messages.",
                    );
                  }}
                />
              </Modal>
            )}
            {box === "review" && (
              <Modal title="Write a review" close={() => show("")}>
                <Form
                  fields={[
                    {
                      name: "rating",
                      label: "Rating",
                      type: "select",
                      required: true,
                      options: [
                        ["", "Choose"],
                        ...[5, 4, 3, 2, 1].map((n) => [n, plural(n, "star")]),
                      ],
                    },
                    {
                      name: "comment",
                      label: "How was your stay?",
                      type: "area",
                      max: 3000,
                      empty: "",
                    },
                  ]}
                  submit="Post review"
                  onSubmit={async (v) => {
                    await api(`/api/bookings/${id}/review`, {
                      method: "POST",
                      body: { rating: Number(v.rating), comment: v.comment },
                    });
                    show("");
                    say("Thank you. Your review is on the villa's page.");
                  }}
                />
              </Modal>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}
const refundState = {
  REQUESTED: "waiting for approval",
  PROCESSING: "on its way",
  PROCESSED: "sent",
  FAILED: "being checked",
  REJECTED: "declined",
};
function CancelForm({ booking, done }) {
  // Asked again when the window opens: a stay that has begun cannot be cancelled here
  const fresh = useLoad(
    (signal) => api("/api/bookings/" + booking.id, { signal }),
    [booking.id],
  );
  return (
    <Loaded from={fresh}>
      {(b) =>
        !b.cancellation ? (
          <p>
            This booking can no longer be cancelled here. Please contact us.
          </p>
        ) : (
          <>
            <p>
              {b.paid === 0
                ? "Nothing has been paid for this booking."
                : `You paid ${rupees(b.paid)}. Cancelled bookings are not refunded.`}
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
              onSubmit={async (v) => {
                try {
                  await api(`/api/bookings/${b.id}/cancel`, {
                    method: "POST",
                    body: {
                      reason: v.reason,
                      expectedRefund: b.cancellation.refund,
                    },
                  });
                } catch (error) {
                  if (error.code === "REFUND_CHANGED") fresh.reload();
                  throw error;
                }
                done("Your booking is cancelled.");
              }}
            />
          </>
        )
      }
    </Loaded>
  );
}

export function Thread({ messages, staffView = false }) {
  return (
    <div className="messages">
      {messages.map((m, i) => (
        <p key={i} className={m.fromStaff === staffView ? "mine" : ""}>
          <small>
            {m.fromStaff ? brand : staffView ? "Guest" : "You"} ·{" "}
            {moment(m.createdAt)}
          </small>
          {m.body}
        </p>
      ))}
    </div>
  );
}

function Messages() {
  const all = useLoad((signal) => api("/api/enquiries", { signal }), []);
  return (
    <Loaded
      from={all}
      empty="Requests about your bookings and our replies appear here."
    >
      {(rows) =>
        rows.map((e) => (
          <details key={e.id}>
            <summary>
              {e.subject} · {label(e.status)}
            </summary>
            <Thread messages={e.messages} />
            <Form
              key={e.messages.length}
              fields={[
                {
                  name: "message",
                  label: "Your reply",
                  type: "area",
                  rows: 3,
                  required: true,
                  max: 5000,
                },
              ]}
              submit="Send reply"
              onSubmit={async (v) => {
                await api(`/api/enquiries/${e.id}/messages`, {
                  method: "POST",
                  body: v,
                });
                all.reload();
              }}
            />
          </details>
        ))
      }
    </Loaded>
  );
}

function Notifications({ open }) {
  const all = useLoad(async (signal) => {
    const rows = await api("/api/me/notifications", { signal });
    if (rows.some((n) => !n.readAt))
      api("/api/me/notifications/read", { method: "POST" }).catch(() => {});
    return rows;
  }, []);
  return (
    <Loaded from={all} empty="Nothing new.">
      {(rows) =>
        rows.map((n) => (
          <div className="row note" key={n.id}>
            <span className={n.readAt ? "" : "unread"}>
              {n.title}
              <small>{moment(n.createdAt)}</small>
              {n.body && <p>{n.body}</p>}
            </span>
            {n.bookingId && (
              <button className="line" onClick={() => open(n.bookingId)}>
                Open
              </button>
            )}
          </div>
        ))
      }
    </Loaded>
  );
}

function Profile({ session }) {
  return (
    <>
      <Facts rows={[["Email", session.profile.email]]} />
      <Form
        value={session.profile}
        fields={[
          {
            name: "fullName",
            label: "Full name",
            required: true,
            max: 120,
            pattern: ".*\\S.*",
            autoComplete: "name",
          },
          {
            name: "phone",
            label: "Phone",
            type: "tel",
            pattern: PHONE,
            title: "7 to 20 digits. You can start with + and use spaces.",
            empty: "",
            autoComplete: "tel",
          },
        ]}
        onSubmit={async (v) => {
          setProfile(await api("/api/me", { method: "PUT", body: v }));
          return "Saved";
        }}
      />
      <details>
        <summary>Change password</summary>
        <NewPassword />
      </details>
    </>
  );
}
