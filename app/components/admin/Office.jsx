import { useState } from "react";
import { list } from "../../data";
import { api, query } from "../../lib/api";
import { date, label, moment, REQUEST, rupees } from "../../lib/format";
import { inOwnWords, siteVilla, welcome } from "../../lib/villas";
import { Thread } from "../Account";
import { chat, digits } from "../Visit";
import { useDesk, VillaSelect } from "../Admin";
import { Facts, Form, Loaded, Notice, Table, useAction, useLoad } from "../ui";
import { Options } from "./Bookings";

export function Guests() {
  const [q, search] = useState("");
  const data = useLoad(
    (signal) => api("/api/admin/customers" + query({ q }), { signal }),
    [q],
  );
  return (
    <>
      <form
        className="filterBar"
        onSubmit={(e) => {
          e.preventDefault();
          search(e.currentTarget.q.value.trim());
        }}
      >
        <input
          type="search"
          name="q"
          aria-label="Search guests"
          placeholder="Name, email or phone"
        />
        <button className="line">Search</button>
      </form>
      <Loaded from={data} empty="No guests found.">
        {(rows) => (
          <Table
            rows={rows}
            columns={[
              ["Name", (c) => c.fullName || "–"],
              ["Email", (c) => c.email],
              ["Phone", (c) => c.phone || "–"],
              ["Bookings", (c) => c.bookings],
              ["Last stay", (c) => date(c.lastStay) || "–"],
              ["Paid", (c) => rupees(c.spent)],
            ]}
          />
        )}
      </Loaded>
    </>
  );
}

/** What guests ask through "Send your query" on the Contact page and in the chat. Answered by WhatsApp or a call. */
export function Queries() {
  const { can } = useDesk(),
    act = useAction(),
    [status, set] = useState("");
  const data = useLoad(
    (signal) => api("/api/admin/queries" + query({ status }), { signal }),
    [status],
  );
  const mark = (x, to) =>
    act.run(async () => {
      await api(`/api/admin/enquiries/${x.id}/status`, {
        method: "PUT",
        body: { status: to },
      });
      data.reload();
    });
  return (
    <>
      <div className="filterBar">
        <Options
          name="Status"
          value={status}
          options={[
            ["", "All queries"],
            ["NEW", "New"],
            ["RESOLVED", "Answered"],
          ]}
          change={set}
        />
      </div>
      <Notice error={act.error} />
      <Loaded from={data} empty="No queries.">
        {(rows) =>
          rows.map((x) => {
            const answered = x.status === "RESOLVED";
            return (
              <article className="query" key={x.id}>
                <h3>{x.name}</h3>
                <p>
                  <a className="link" href={"tel:" + digits(x.phone)}>
                    {x.phone}
                  </a>
                  {x.propertyName && " · " + x.propertyName} ·{" "}
                  {moment(x.createdAt)} ·{" "}
                  <span className={answered ? "" : "state new"}>
                    {answered ? "Answered" : "New"}
                  </span>
                </p>
                <p className="lines">{x.message}</p>
                <div className="filters">
                  <a
                    className="primary"
                    href={chat(
                      x.phone,
                      `Hello ${x.name}, this is ECR Beach Stays. You asked: “${x.message}”\n\n`,
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Answer on WhatsApp
                  </a>
                  <button
                    className="line"
                    disabled={act.busy}
                    onClick={() => mark(x, answered ? "NEW" : "RESOLVED")}
                  >
                    {answered ? "Mark as new" : "Mark as answered"}
                  </button>
                  {can("OWNER_ONLY") && (
                    <button
                      className="line"
                      disabled={act.busy}
                      onClick={() =>
                        confirm(`Delete the query from ${x.name} for good?`) &&
                        act.run(async () => {
                          await api("/api/admin/enquiries/" + x.id, {
                            method: "DELETE",
                          });
                          data.reload();
                        })
                      }
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            );
          })
        }
      </Loaded>
    </>
  );
}

const enquiryStates = ["NEW", "IN_PROGRESS", "RESOLVED"];
const deleteEnquiry = (e, act, then) =>
  confirm(
    `Delete “${e.subject}” from ${e.name} for good? The guest no longer sees it either.`,
  ) &&
  act.run(async () => {
    await api("/api/admin/enquiries/" + e.id, { method: "DELETE" });
    then();
  });

export function Enquiries({ id, open }) {
  const { can } = useDesk(),
    act = useAction(),
    [f, set] = useState({ status: "", propertyId: "" });
  const data = useLoad(
    (signal) =>
      id ? undefined : api("/api/admin/enquiries" + query(f), { signal }),
    [JSON.stringify(f), id],
  );
  if (id) return <Enquiry key={id} id={id} back={() => open()} />;
  return (
    <>
      <div className="filterBar">
        <Options
          name="Status"
          value={f.status}
          options={[
            ["", "Any status"],
            ...enquiryStates.map((x) => [x, label(x)]),
          ]}
          change={(status) => set({ ...f, status })}
        />
        <VillaSelect
          value={f.propertyId}
          change={(propertyId) => set({ ...f, propertyId })}
        />
      </div>
      <Notice error={act.error} />
      <Loaded from={data} empty="No enquiries.">
        {(rows) => (
          <Table
            className="stays"
            rows={rows}
            open={(e) => open(e.id)}
            columns={[
              ["Subject", (e) => e.subject],
              ["From", (e) => e.name],
              ["Villa", (e) => e.propertyName || "–"],
              [
                "Status",
                (e) => (
                  <span className={"state " + e.status.toLowerCase()}>
                    {label(e.status)}
                  </span>
                ),
              ],
              ["Latest", (e) => moment(e.updatedAt)],
              ...(can("OWNER_ONLY")
                ? [
                    [
                      "Delete",
                      (e) => (
                        <button
                          className="line"
                          disabled={act.busy}
                          onClick={() => deleteEnquiry(e, act, data.reload)}
                        >
                          Delete
                        </button>
                      ),
                    ],
                  ]
                : []),
            ]}
          />
        )}
      </Loaded>
    </>
  );
}

function Enquiry({ id, back }) {
  const { can, go } = useDesk(),
    data = useLoad(
      (signal) => api("/api/admin/enquiries/" + id, { signal }),
      [id],
    ),
    act = useAction();
  return (
    <>
      <button className="line" onClick={back}>
        All enquiries
      </button>
      <Loaded from={data}>
        {(e) => (
          <>
            <h3>{e.subject}</h3>
            <Facts
              rows={[
                ["From", e.name],
                ["Email", e.email],
                ["Received", moment(e.createdAt)],
              ]}
            />
            {e.bookingId && (
              <button
                className="line"
                onClick={() => go("bookings", e.bookingId)}
              >
                Open the booking
              </button>
            )}
            {!e.bookingId && e.subject.startsWith(REQUEST) && (
              <div className="filters">
                <button
                  className="primary"
                  onClick={() => go("bookings", "request-" + id)}
                >
                  Make this booking
                </button>
              </div>
            )}
            <Thread messages={e.messages} staffView />
            <Form
              key={e.messages.length}
              fields={[
                {
                  name: "message",
                  label: "Reply",
                  type: "area",
                  required: true,
                  max: 5000,
                  hint: "The guest receives this by email",
                },
              ]}
              submit="Send reply"
              onSubmit={async (v) => {
                await api(`/api/admin/enquiries/${id}/reply`, {
                  method: "POST",
                  body: v,
                });
                data.reload();
              }}
            />
            <Notice error={act.error} />
            <div className="filters" role="group" aria-label="Status">
              {enquiryStates.map((status) => (
                <button
                  key={status}
                  aria-pressed={e.status === status}
                  disabled={act.busy}
                  onClick={() =>
                    act.run(async () => {
                      await api(`/api/admin/enquiries/${id}/status`, {
                        method: "PUT",
                        body: { status },
                      });
                      data.reload();
                    })
                  }
                >
                  {label(status)}
                </button>
              ))}
            </div>
            {can("OWNER_ONLY") && (
              <button
                className="line"
                disabled={act.busy}
                onClick={() => deleteEnquiry(e, act, back)}
              >
                Delete this enquiry
              </button>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

const useContent = () =>
  useLoad((signal) => api("/api/public/content", { signal }), []);
const saveContent = (key, body) =>
  api("/api/admin/content/" + key, { method: "PUT", body });

/** The words about each villa on the home page and at the top of its own page. */
export function HomePage() {
  const data = useContent(),
    [slug, set] = useState(list[0].slug);
  const save = async (home) => {
    await saveContent("home", home);
    data.reload();
    return "Saved. Guests see it on the home page.";
  };
  return (
    <Loaded from={data}>
      {({ home = {} }) => (
        <>
          <h3>Under “Seven villas on the East Coast Road”</h3>
          <Form
            value={{ welcome: home.welcome || welcome }}
            fields={[
              {
                name: "welcome",
                label: "Text",
                type: "area",
                rows: 2,
                max: 300,
                empty: "",
              },
            ]}
            onSubmit={(v) => save({ ...home, ...v })}
          />
          <h3>Features of a villa</h3>
          <div className="filterBar">
            <select
              aria-label="Villa"
              value={slug}
              onChange={(e) => set(e.target.value)}
            >
              {list.map((v) => (
                <option key={v.slug} value={v.slug}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <Form
            key={slug}
            value={inOwnWords(siteVilla(slug), home)}
            fields={[
              {
                name: "features",
                label: "Features, separated by commas",
                type: "list",
                wide: true,
                max: 400,
                hint: "For example: Swimming pool, Four bedrooms, Projector, Volleyball court",
              },
              {
                name: "story",
                label: "About the villa",
                type: "area",
                rows: 3,
                max: 400,
                empty: "",
              },
            ]}
            onSubmit={(v) =>
              save({ ...home, villas: { ...home.villas, [slug]: v } })
            }
          />
        </>
      )}
    </Loaded>
  );
}
