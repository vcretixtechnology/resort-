import { useState } from "react";
import { list } from "../../data";
import { api } from "../../lib/api";
import { date, label, plural, rupees, today } from "../../lib/format";
import { nightNames, nightOf, siteVilla } from "../../lib/villas";
import { useDesk, VillaSelect } from "../Admin";
import { ClosedDates, Closing, useOpening } from "./Availability";
import {
  Facts,
  Form,
  Loaded,
  Modal,
  Notice,
  Table,
  useAction,
  useLoad,
} from "../ui";

const useVilla = (id) =>
  useLoad(
    (signal) =>
      id ? api("/api/admin/properties/" + id, { signal }) : undefined,
    [id],
  );

const number = (name, text, more) => ({
  name,
  label: text,
  type: "number",
  required: true,
  ...more,
});
const money = (name, text, more) => ({
  name,
  label: text + " in ₹",
  type: "money",
  required: true,
  ...more,
});

const detailFields = [
  { name: "name", label: "Name", required: true, max: 120 },
  {
    name: "slug",
    label: "Web address name",
    required: true,
    max: 80,
    pattern: "[a-z0-9]+(-[a-z0-9]+)*",
    title: "Small letters, numbers and dashes",
    hint: "Must match the villa's page, for example white-villa",
  },
  { name: "city", label: "Town or city", max: 100, empty: "" },
  { name: "address", label: "Address", max: 500, empty: "" },
  {
    name: "description",
    label: "Description",
    type: "area",
    max: 10000,
    empty: "",
  },
  {
    name: "amenities",
    label: "Amenities, separated by commas",
    type: "list",
    wide: true,
  },
  {
    name: "houseRules",
    label: "House rules",
    type: "area",
    max: 10000,
    empty: "",
  },
  number("maxGuests", "Most guests", { min: 1, max: 200 }),
  number("baseGuests", "Guests included in the price", { min: 1, max: 200 }),
  number("minNights", "Shortest stay in nights", {
    min: 1,
    max: 365,
    default: 1,
  }),
  number("maxNights", "Longest stay in nights", {
    min: 1,
    max: 365,
    default: 30,
  }),
  {
    name: "checkInTime",
    label: "Check-in from",
    type: "time",
    required: true,
    default: "14:00",
  },
  {
    name: "checkOutTime",
    label: "Check-out by",
    type: "time",
    required: true,
    default: "11:00",
  },
  {
    name: "wholeBookingEnabled",
    label: "Guests can book the entire villa",
    type: "checkbox",
    default: true,
  },
  {
    name: "roomBookingEnabled",
    label: "Guests can book single rooms",
    type: "checkbox",
    default: true,
  },
  {
    name: "sameDayTurnover",
    label: "A new guest can arrive on the day another leaves",
    type: "checkbox",
    default: true,
  },
];
const checkDetails = (v) =>
  v.baseGuests > v.maxGuests
    ? "Included guests cannot be more than the most guests."
    : v.minNights > v.maxNights
      ? "The shortest stay cannot be longer than the longest stay."
      : !v.wholeBookingEnabled && !v.roomBookingEnabled
        ? "Choose at least one way to book: the entire villa or single rooms."
        : "";
const toDetails = (v) => ({
  latitude: null,
  longitude: null,
  ...v,
  cancellationPolicy: [], // cancelled bookings are not refunded
});
/** What a villa's details hold now, as the backend takes them. */
const detailsOf = (p) => ({
  latitude: p.latitude,
  longitude: p.longitude,
  cancellationPolicy: [], // cancelled bookings are not refunded
  ...Object.fromEntries(
    detailFields.filter((f) => f.name).map((f) => [f.name, p[f.name]]),
  ),
});
const night = (name, text) => money(name, text + " night", { min: 1 });
/** What the owner sets: the entire villa by the night, and its advance. */
const priceFields = [
  night("weekdayPrice", "Monday to Thursday"),
  night("fridayPrice", "Friday"),
  night("saturdayPrice", "Saturday"),
  night("sundayPrice", "Sunday"),
  number("saturdayGuests", "Guests included on Saturday night", {
    required: false,
    min: 1,
    max: 200,
    hint: "Empty: as on other nights",
  }),
  number("advancePercent", "Advance for the entire villa in %", {
    min: 1,
    max: 100,
    default: 50,
  }),
];
/** The couple room by the day. A villa that has it keeps it; a new villa may go without. */
const roomFields = (required) => [
  { heading: "Couple room (1BHK), by the day" },
  money("dayPrice", "Price for one room", {
    required,
    min: 1,
    hint: required ? undefined : "Empty: only the entire villa",
  }),
  money("dayAdvance", "Advance for one room", {
    required,
    min: 1,
    hint: required ? undefined : "Empty: the same % as for the villa",
  }),
  {
    name: "dayFrom",
    label: "From",
    type: "time",
    required: true,
    default: "09:00",
  },
  {
    name: "dayUntil",
    label: "Until",
    type: "time",
    required: true,
    default: "18:00",
  },
];
const checkPrices = (v) =>
  v.dayUntil && v.dayUntil <= v.dayFrom
    ? "The couple room must end after it starts."
    : "";
const FRIDAY = 5,
  SATURDAY = 6,
  SUNDAY = 7;
/** The form as the backend takes it. What the form does not ask for stays as it is in the villa `p`. */
const toPrices = (v, p = {}) => {
  const own = { [FRIDAY]: v.fridayPrice, [SUNDAY]: v.sundayPrice };
  const nightRates = nightNames
    .map((_, i) => {
      const n = i + 1;
      return {
        night: n,
        price: own[n] === v.weekdayPrice ? null : (own[n] ?? null),
        guests:
          n === SATURDAY
            ? (v.saturdayGuests ?? null)
            : (p.nightRates?.find((r) => r.night === n)?.guests ?? null),
      };
    })
    .filter((r) => r.price !== null || r.guests !== null);
  return {
    weekdayPrice: v.weekdayPrice,
    weekendPrice: v.saturdayPrice,
    weekendDays: [SATURDAY],
    nightRates,
    advancePercent: v.advancePercent,
    extraAdultPrice: p.extraAdultPrice ?? 0,
    extraChildPrice: p.extraChildPrice ?? 0,
    taxPercent: p.taxPercent ?? 0,
    securityDeposit: p.securityDeposit ?? 0,
    nonRefundableDiscountPercent: 0,
    dayPrice: v.dayPrice ?? null,
    dayAdvance: v.dayAdvance ?? null,
    dayFrom: v.dayFrom || p.dayFrom,
    dayUntil: v.dayUntil || p.dayUntil,
    dayGuests: p.dayGuests ?? 2,
  };
};
const fromPrices = (p) => ({
  ...p,
  weekdayPrice: nightOf(p, 1).price,
  fridayPrice: nightOf(p, FRIDAY).price,
  saturdayPrice: nightOf(p, SATURDAY).price,
  sundayPrice: nightOf(p, SUNDAY).price,
  saturdayGuests: p.nightRates?.find((r) => r.night === SATURDAY)?.guests,
});

/** Closes dates of a villa straight from the list: all of it or, where couple rooms are let, single rooms. */
function CloseVilla({ id, close, done }) {
  const villa = useVilla(id);
  if (!villa.data)
    return (
      <Modal title="Close" close={close}>
        <Loaded from={villa}>{() => null}</Loaded>
      </Modal>
    );
  const p = villa.data;
  return (
    <Closing
      villa={{
        propertyId: id,
        property: p.name,
        byRoom: p.roomBookingEnabled || p.dayPrice !== null,
        days: [{ rooms: p.rooms.map((r) => ({ roomId: r.id, room: r.name })) }],
      }}
      day={today()}
      close={close}
      done={done}
    />
  );
}

export function Villas({ id, open }) {
  const { can, villas } = useDesk(),
    [closing, show] = useState(null);
  const blocks = useLoad(
    (signal) => (id ? undefined : api("/api/admin/blocks", { signal })),
    [id],
  );
  const again = () => {
    show(null);
    blocks.reload();
  };
  const opening = useOpening(again);
  if (id === "new") return <NewVilla open={open} />;
  if (id) return <VillaDesk key={id} id={id} open={open} />;
  return (
    <>
      {villas.length === 0 ? (
        <p>
          No villas yet. Add each villa with its real prices and rooms, then
          open it for booking. Guests cannot book until you do.
        </p>
      ) : (
        <Table
          className="stays"
          rows={villas}
          open={(v) => open(v.id)}
          columns={[
            ["Villa", (v) => v.name],
            [
              "Bookings",
              (v) =>
                v.status === "ACTIVE"
                  ? "Open"
                  : v.status === "DISABLED"
                    ? "Closed"
                    : "Archived",
            ],
            ["Rooms", (v) => v.roomCount],
            ["Guests", (v) => v.maxGuests],
            ["Weekday", (v) => rupees(v.weekdayPrice)],
            ["Weekend", (v) => rupees(v.weekendPrice)],
            ...(can("MANAGE_BOOKINGS")
              ? [
                  [
                    "Close",
                    (v) =>
                      v.status === "ACTIVE" && (
                        <button className="line" onClick={() => show(v.id)}>
                          Close
                        </button>
                      ),
                  ],
                ]
              : []),
            ...(can("EDIT_PROPERTY")
              ? [
                  [
                    "Edit",
                    (v) => (
                      <button className="line" onClick={() => open(v.id)}>
                        Edit
                      </button>
                    ),
                  ],
                ]
              : []),
          ]}
        />
      )}
      {can("OWNER_ONLY") && (
        <button className="primary" onClick={() => open("new")}>
          Add villa
        </button>
      )}
      <Notice error={blocks.error || opening.error} />
      <ClosedDates blocks={blocks.data || []} opening={opening} />
      {closing && (
        <CloseVilla id={closing} close={() => show(null)} done={again} />
      )}
    </>
  );
}

function NewVilla({ open }) {
  const { villas, reloadVillas } = useDesk();
  const missing = list.filter((v) => !villas.some((x) => x.slug === v.slug)),
    [slug, set] = useState(missing[0]?.slug || "");
  const v = siteVilla(slug);
  return (
    <>
      <button className="line" onClick={() => open()}>
        All villas
      </button>
      {missing.length > 0 && (
        <label>
          Villa on the website
          <select value={slug} onChange={(e) => set(e.target.value)}>
            {missing.map((x) => (
              <option key={x.slug} value={x.slug}>
                {x.name}
              </option>
            ))}
            <option value="">Another villa, without its own page yet</option>
          </select>
        </label>
      )}
      <Form
        key={slug}
        value={
          v
            ? {
                name: v.name,
                slug: v.slug,
                description: v.story,
                amenities: v.features.filter(
                  (f) => !f.startsWith("No ") && !f.startsWith("Two "),
                ),
              }
            : {}
        }
        fields={[
          ...detailFields,
          { heading: "Prices" },
          ...priceFields,
          ...roomFields(false),
        ]}
        check={(v) => checkDetails(v) || checkPrices(v)}
        submit="Add villa"
        onSubmit={async (values) => {
          const details = Object.fromEntries(
            detailFields
              .filter((f) => f.name)
              .map((f) => [f.name, values[f.name]]),
          );
          const made = await api("/api/admin/properties", {
            method: "POST",
            body: { details: toDetails(details), prices: toPrices(values) },
          });
          reloadVillas();
          open(made.id);
        }}
      />
    </>
  );
}

function VillaDesk({ id, open }) {
  const { can, go, reloadVillas } = useDesk(),
    villa = useVilla(id),
    [box, show] = useState(null),
    act = useAction();
  const edit = can("EDIT_PROPERTY"),
    price = can("EDIT_PRICES");
  const again = () => {
    show(null);
    villa.reload();
    reloadVillas();
  };
  const opening = useOpening(again);
  const status = (path, to, question) =>
    (!question || confirm(question)) &&
    act.run(async () => {
      await api(path, { method: "PUT", body: { status: to } });
      again();
    });
  return (
    <>
      <button className="line" onClick={() => open()}>
        All villas
      </button>
      <Loaded from={villa}>
        {(p) => {
          const url = "/api/admin/properties/" + id;
          const blocks = p.blocks
            .filter((b) => b.endDate > today())
            .map((b) => ({
              ...b,
              propertyName: p.name,
              roomNames: p.rooms
                .filter((r) => b.roomIds?.includes(r.id))
                .map((r) => r.name),
            }));
          const closedToday = (r) =>
            blocks.some(
              (b) => b.startDate <= today() && b.roomIds?.includes(r.id),
            );
          return (
            <>
              <h2>{p.name}</h2>
              <Notice error={act.error || opening.error} />
              <p>
                {p.status === "ACTIVE"
                  ? "Open: guests can book this villa on the website."
                  : p.status === "DISABLED"
                    ? "Closed: guests cannot book this villa yet."
                    : "Archived."}
              </p>
              <div className="filters">
                {edit && p.status !== "ACTIVE" && (
                  <button
                    disabled={
                      act.busy || !p.rooms.some((r) => r.status === "ACTIVE")
                    }
                    onClick={() => status(url + "/status", "ACTIVE")}
                  >
                    Open for booking
                  </button>
                )}
                {edit && p.status === "ACTIVE" && (
                  <button
                    disabled={act.busy}
                    onClick={() =>
                      status(
                        url + "/status",
                        "DISABLED",
                        "Stop new bookings for " +
                          p.name +
                          "? Existing bookings stay.",
                      )
                    }
                  >
                    Close for booking
                  </button>
                )}
                {can("OWNER_ONLY") && p.status === "DISABLED" && (
                  <button
                    disabled={act.busy}
                    onClick={() =>
                      status(
                        url + "/status",
                        "ARCHIVED",
                        "Archive " + p.name + "?",
                      )
                    }
                  >
                    Archive
                  </button>
                )}
              </div>
              {price && (
                <>
                  <h3>Prices</h3>
                  <div className="row">
                    <span>
                      {rupees(p.weekdayPrice)} weekday ·{" "}
                      {rupees(p.weekendPrice)} weekend
                    </span>
                    <button className="line" onClick={() => go("pricing", id)}>
                      Edit prices
                    </button>
                  </div>
                </>
              )}
              <h3>Rooms</h3>
              {p.rooms.length === 0 && (
                <p>
                  Add at least one room. A villa that is only booked whole still
                  needs one.
                </p>
              )}
              {p.rooms.map((r) => (
                <div className="row" key={r.id}>
                  <span>
                    {r.name}
                    <small>
                      {plural(r.capacity, "guest")} · {rupees(r.weekdayPrice)} /{" "}
                      {rupees(r.weekendPrice)} ·{" "}
                      {r.status !== "ACTIVE"
                        ? "Closed on all dates"
                        : closedToday(r)
                          ? "Closed today"
                          : label(r.housekeepingStatus)}
                    </small>
                  </span>
                  <button className="line" onClick={() => show({ room: r })}>
                    Edit
                  </button>
                </div>
              ))}
              {price && (
                <button
                  className="primary"
                  onClick={() => show({ room: null })}
                >
                  Add room
                </button>
              )}
              <ClosedDates blocks={blocks} opening={opening} />
              <h3>Details</h3>
              {edit ? (
                <Form
                  value={p}
                  fields={detailFields}
                  check={checkDetails}
                  submit="Save details"
                  onSubmit={async (v) => {
                    await api(url, {
                      method: "PUT",
                      body: {
                        ...toDetails(v),
                        latitude: p.latitude,
                        longitude: p.longitude,
                      },
                    });
                    reloadVillas();
                    return "Saved";
                  }}
                />
              ) : (
                <Facts
                  rows={[
                    ["Address", p.address],
                    ["Most guests", p.maxGuests],
                    ["House rules", p.houseRules],
                  ]}
                />
              )}
              {box?.closing && (
                <Closing
                  villa={{
                    propertyId: id,
                    property: p.name,
                    days: [{ rooms: p.rooms }],
                  }}
                  room={{ roomId: box.closing.id, room: box.closing.name }}
                  day={today()}
                  close={() => show(null)}
                  done={again}
                />
              )}
              {box && !box.closing && (
                <Modal
                  title={box.room?.name || "Add room"}
                  close={() => show(null)}
                >
                  <Room
                    villa={p}
                    room={box.room}
                    done={again}
                    status={status}
                    shut={() => show({ closing: box.room })}
                  />
                </Modal>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function Room({ villa, room, done, status, shut }) {
  const { can } = useDesk();
  const details = [
    { name: "name", label: "Name", required: true, max: 120, wide: true },
    number("capacity", "Most guests", { min: 1, max: 50 }),
    number("baseGuests", "Guests included", { min: 1, max: 50 }),
    {
      name: "amenities",
      label: "Amenities, separated by commas",
      type: "list",
      wide: true,
    },
    {
      name: "description",
      label: "Description",
      type: "area",
      rows: 2,
      max: 5000,
      empty: "",
    },
  ];
  const prices = [
    money("weekdayPrice", "Weekday night"),
    money("weekendPrice", "Weekend night"),
  ];
  const check = (v) =>
    v.baseGuests > v.capacity
      ? "Included guests cannot be more than the most guests."
      : "";
  if (!room)
    return (
      <Form
        fields={[...details, ...prices]}
        check={check}
        submit="Add room"
        onSubmit={async ({ weekdayPrice, weekendPrice, ...d }) => {
          await api(`/api/admin/properties/${villa.id}/rooms`, {
            method: "POST",
            body: {
              details: { ...d, sortOrder: villa.rooms.length },
              prices: { weekdayPrice, weekendPrice },
            },
          });
          done();
        }}
      />
    );
  const url = "/api/admin/rooms/" + room.id;
  return (
    <>
      {can("MANAGE_BOOKINGS") && (
        <Form
          value={{ status: room.housekeepingStatus }}
          fields={[
            {
              name: "status",
              label: "Housekeeping",
              type: "select",
              wide: true,
              options: ["AVAILABLE", "OCCUPIED", "CLEANING", "MAINTENANCE"].map(
                (x) => [x, label(x)],
              ),
            },
          ]}
          submit="Update"
          onSubmit={async (v) => {
            await api(url + "/housekeeping", { method: "PUT", body: v });
            done();
          }}
        />
      )}
      {can("EDIT_PRICES") && (
        <Form
          value={room}
          fields={prices}
          submit="Save prices"
          onSubmit={async (v) => {
            await api(url + "/prices", { method: "PUT", body: v });
            done();
          }}
        />
      )}
      {can("EDIT_PROPERTY") && (
        <>
          <Form
            value={room}
            fields={details}
            check={check}
            submit="Save details"
            onSubmit={async (v) => {
              await api(url, {
                method: "PUT",
                body: { ...v, sortOrder: room.sortOrder },
              });
              done();
            }}
          />
          <div className="filters">
            {room.status !== "ACTIVE" ? (
              <button onClick={() => status(url + "/status", "ACTIVE")}>
                Open room
              </button>
            ) : (
              can("MANAGE_BOOKINGS") && (
                <button onClick={shut}>Close room</button>
              )
            )}
            <button
              onClick={() =>
                status(
                  url + "/status",
                  "ARCHIVED",
                  "Remove " + room.name + " for good?",
                )
              }
            >
              Remove room
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function Pricing({ id: asked }) {
  const { can, villas, reloadVillas } = useDesk(),
    [id, set] = useState(
      asked || villas.find((v) => v.status !== "ARCHIVED")?.id || "",
    ),
    villa = useVilla(id),
    [box, show] = useState(null),
    act = useAction();
  if (!id) return <p>Add a villa first.</p>;
  const again = () => {
    show(null);
    villa.reload();
  };
  return (
    <>
      <VillaSelect value={id} change={set} all={null} />
      <Loaded from={villa}>
        {(p) =>
          p.id !== id ? null : (
            <>
              <p>
                New prices apply to new bookings. Existing bookings keep the
                price they agreed.
              </p>
              {can("EDIT_PROPERTY") && (
                <>
                  <h3>Check-in and check-out</h3>
                  <Form
                    key={"times " + p.id}
                    value={p}
                    fields={detailFields.filter((f) =>
                      ["checkInTime", "checkOutTime"].includes(f.name),
                    )}
                    submit="Save times"
                    onSubmit={async (v) => {
                      await api(`/api/admin/properties/${id}`, {
                        method: "PUT",
                        body: { ...detailsOf(p), ...v },
                      });
                      villa.reload();
                      return "Times saved";
                    }}
                  />
                  <h3>Prices</h3>
                </>
              )}
              <Form
                key={p.id}
                value={fromPrices(p)}
                fields={[
                  ...priceFields,
                  ...(p.dayPrice === null ? [] : roomFields(true)),
                ]}
                check={checkPrices}
                submit="Save prices"
                onSubmit={async (v) => {
                  await api(`/api/admin/properties/${id}/prices`, {
                    method: "PUT",
                    body: toPrices(v, p),
                  });
                  reloadVillas();
                  return "Saved";
                }}
              />
              <h3>Special dates</h3>
              <p>
                Another price for a festival or a holiday, for example New Year.
              </p>
              <Notice error={act.error} />
              {p.priceRules.map((r) => (
                <div className="row" key={r.id}>
                  <span>
                    {r.name}
                    <small>
                      {date(r.startDate)} – {date(r.endDate)} ·{" "}
                      {rupees(r.weekdayPrice)}
                      {r.weekendPrice !== r.weekdayPrice &&
                        " / " + rupees(r.weekendPrice)}{" "}
                      a night
                    </small>
                  </span>
                  <button
                    className="line"
                    disabled={act.busy}
                    onClick={() =>
                      confirm("Remove " + r.name + "?") &&
                      act.run(async () => {
                        await api("/api/admin/price-rules/" + r.id, {
                          method: "DELETE",
                        });
                        again();
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button className="primary" onClick={() => show(true)}>
                Add special dates
              </button>
              {box && (
                <Modal title="Add special dates" close={() => show(null)}>
                  <Form
                    fields={[
                      {
                        name: "name",
                        label: "Name",
                        required: true,
                        max: 80,
                        wide: true,
                        placeholder: "New Year",
                      },
                      {
                        name: "startDate",
                        label: "First night",
                        type: "date",
                        required: true,
                      },
                      {
                        name: "endDate",
                        label: "Last night",
                        type: "date",
                        required: true,
                      },
                      money("price", "Entire villa, one night", {
                        min: 1,
                        wide: true,
                      }),
                    ]}
                    check={(v) =>
                      v.endDate < v.startDate
                        ? "The last night is before the first night."
                        : ""
                    }
                    onSubmit={async ({ price, ...v }) => {
                      await api(`/api/admin/properties/${id}/price-rules`, {
                        method: "POST",
                        body: {
                          ...v,
                          roomId: null,
                          weekdayPrice: price,
                          weekendPrice: price,
                          minNights: 1,
                          priority: 0,
                        },
                      });
                      again();
                    }}
                  />
                </Modal>
              )}
            </>
          )
        }
      </Loaded>
    </>
  );
}
