import { useState } from "react";
import { api, query } from "../../lib/api";
import {
  addDays,
  clock,
  label,
  longDay,
  today,
  weekdayDate,
} from "../../lib/format";
import { useDesk } from "../Admin";
import { Form, Loaded, Modal, Notice, Table, useAction, useLoad } from "../ui";

/** The day with its weekday, and the time under it. */
const when = (day, time) => (
  <>
    {weekdayDate(day)}
    {time && <small>{clock(time)}</small>}
  </>
);
const arrives = (b) =>
  when(b.checkIn, b.mode === "DAY" ? b.dayFrom : b.checkInTime);
const leaves = (b) =>
  when(b.checkOut, b.mode === "DAY" ? b.dayUntil : b.checkOutTime);

/** The villa with the rooms it is about; without rooms it is the entire villa. */
const place = (name, rooms, note = "") => (
  <>
    {name}
    {rooms && <small>{rooms.join(", ") + note}</small>}
  </>
);
const closedRooms = (block) => (block.whole ? null : block.roomNames);

/** Opens closed dates again, after a question. */
export function useOpening(again) {
  const act = useAction();
  const open = (b) =>
    confirm(
      `Open ${[b.propertyName, ...(closedRooms(b) || [])].join(", ")} again for these dates?`,
    ) &&
    act.run(async () => {
      await api("/api/admin/blocks/" + b.id, { method: "DELETE" });
      again();
    });
  return { ...act, open };
}

/** The dates that are closed now or later. */
export function ClosedDates({ blocks, opening }) {
  const { can } = useDesk();
  if (!blocks.length) return null;
  return (
    <>
      <h3>Closed dates</h3>
      {blocks.map((b) => (
        <div className="row" key={b.id}>
          <span>
            {[b.propertyName, ...(closedRooms(b) || [])].join(", ")}
            <small>
              {weekdayDate(b.startDate)} – {weekdayDate(b.endDate)}
              {b.reason && " · " + b.reason}
            </small>
          </span>
          {can("MANAGE_BOOKINGS") && (
            <button
              className="line"
              disabled={opening.busy}
              onClick={() => opening.open(b)}
            >
              Open again
            </button>
          )}
        </div>
      ))}
    </>
  );
}

/**
 * One line for every villa on this day; a villa with more bookings or closed rooms has a line for each,
 * and one for the rooms that are left if it also rents single rooms.
 */
const linesOf = ([villas, stays, blocks]) =>
  villas.flatMap((v) => {
    const { rooms, state } = v.days[0];
    const free = rooms.filter((r) => r.state === "AVAILABLE");
    const ids = (key) => [...new Set(rooms.map((r) => r[key]).filter(Boolean))];
    const taken = [
      ...ids("bookingId").map((id) => ({
        is: "Booked",
        stay: stays.items.find((b) => b.id === id),
      })),
      ...ids("blockId").map((id) => ({
        is: "Closed",
        block: blocks.find((b) => b.id === id),
      })),
    ];
    if (!taken.length && state === "AVAILABLE") taken.push({ is: "Free" });
    else if (v.byRoom && v.status === "ACTIVE" && free.length)
      taken.push({ is: "Free", left: free });
    else if (!taken.length) taken.push({ is: "Not open" });
    return taken.map((x, i) => ({ ...x, id: v.propertyId + i, villa: v }));
  });

/** What is free on a day, and which bookings are coming. */
export function Availability() {
  const { can, go } = useDesk(),
    [day, set] = useState(today()),
    [way, choose] = useState(""),
    [box, show] = useState(null);
  const manage = can("MANAGE_BOOKINGS");
  const data = useLoad(
    (signal) =>
      Promise.all([
        api("/api/admin/calendar" + query({ from: day, to: day }), { signal }),
        // A day visit also takes the night before it, so tomorrow's are needed as well
        api(
          "/api/admin/bookings" +
            query({
              view: "calendar",
              stayFrom: addDays(day, -1),
              stayTo: addDays(day, 1),
            }),
          { signal },
        ),
        api("/api/admin/blocks", { signal }),
      ]),
    [day],
  );
  const coming = useLoad(
    (signal) =>
      api("/api/admin/bookings" + query({ view: "coming", source: way }), {
        signal,
      }),
    [way],
  );
  const again = () => {
    show(null);
    data.reload();
  };
  const opening = useOpening(again);
  const guest = (b) => (
    <>
      <button className="link" onClick={() => go("bookings", b.id)}>
        {b.guestName}
      </button>
      {b.guestPhone && <small>{b.guestPhone}</small>}
    </>
  );
  const villa = (b) =>
    place(
      b.propertyName,
      b.mode === "WHOLE" ? null : b.roomNames || [],
      b.mode === "DAY" ? " · day visit" : "",
    );
  return (
    <>
      <div className="filterBar">
        <button
          className="line"
          disabled={day <= today()}
          onClick={() => set(addDays(day, -1))}
        >
          Previous day
        </button>
        <input
          type="date"
          aria-label="Day"
          value={day}
          min={today()}
          onChange={(e) => e.target.value >= today() && set(e.target.value)}
        />
        <button className="line" onClick={() => set(addDays(day, 1))}>
          Next day
        </button>
      </div>
      <h3 aria-live="polite">{longDay(day)}</h3>
      <Notice error={opening.error} />
      <Loaded from={data} empty="Add a villa first.">
        {(loaded) => (
          <>
            <Table
              className="stays"
              rows={linesOf(loaded)}
              columns={[
                [
                  "Villa",
                  (x) =>
                    x.stay
                      ? villa(x.stay)
                      : place(
                          x.villa.property,
                          x.block
                            ? closedRooms(x.block)
                            : x.left?.map((r) => r.room),
                        ),
                ],
                [
                  "Status",
                  (x) => (
                    <span className={"state " + x.is.toLowerCase()}>
                      {x.stay?.status === "HELD" ? label("HELD") : x.is}
                      {x.block?.reason && <small>{x.block.reason}</small>}
                    </span>
                  ),
                ],
                ["How booked", (x) => x.stay && label(x.stay.source)],
                ["Guest", (x) => x.stay && guest(x.stay)],
                [
                  "Check-in",
                  (x) =>
                    x.stay
                      ? arrives(x.stay)
                      : x.block
                        ? when(x.block.startDate)
                        : null,
                ],
                [
                  "Check-out",
                  (x) =>
                    x.stay
                      ? leaves(x.stay)
                      : x.block
                        ? when(x.block.endDate)
                        : null,
                ],
                ...(manage
                  ? [
                      [
                        "Change",
                        (x) =>
                          x.is === "Free" ? (
                            <button className="line" onClick={() => show(x)}>
                              Close
                            </button>
                          ) : x.block ? (
                            <button
                              className="line"
                              disabled={opening.busy}
                              onClick={() => opening.open(x.block)}
                            >
                              Open again
                            </button>
                          ) : null,
                      ],
                    ]
                  : []),
              ]}
            />
            <ClosedDates blocks={loaded[2]} opening={opening} />
          </>
        )}
      </Loaded>
      <h3>Coming bookings</h3>
      <div className="filters" role="group" aria-label="How booked">
        {["", "WEBSITE", "WALK_IN", "PHONE"].map((x) => (
          <button key={x} aria-pressed={way === x} onClick={() => choose(x)}>
            {x ? label(x) : "All"}
          </button>
        ))}
      </div>
      <Loaded from={coming}>
        {(r) =>
          r.items.length === 0 ? (
            <p>No coming bookings.</p>
          ) : (
            <Table
              className="stays"
              rows={r.items}
              columns={[
                ["Villa", villa],
                ["How booked", (b) => label(b.source)],
                ["Guest", guest],
                ["Check-in", arrives],
                ["Check-out", leaves],
              ]}
            />
          )
        }
      </Loaded>
      {box && (
        <Closing
          villa={box.villa}
          left={box.left}
          day={day}
          close={() => show(null)}
          done={again}
        />
      )}
    </>
  );
}

/**
 * Closes the entire villa or, where single rooms are rented, only some of them, always for certain dates.
 * `left` are the rooms still free, `room` is the only one it is about.
 */
export function Closing({ villa, left, room, day, close, done }) {
  const all = villa.days[0].rooms;
  const [chosen, choose] = useState(room ? [room.roomId] : []);
  const rooms = left || all;
  return (
    <Modal title={"Close " + (room?.room || villa.property)} close={close}>
      {villa.byRoom && !room && (
        <fieldset className="stayChoice">
          <legend>What to close</legend>
          {!left && (
            <label className="check">
              <input
                type="checkbox"
                checked={!chosen.length}
                onChange={() => choose([])}
              />
              <span>Entire villa</span>
            </label>
          )}
          {rooms.map((r) => (
            <label key={r.roomId} className="check">
              <input
                type="checkbox"
                checked={chosen.includes(r.roomId)}
                onChange={(e) =>
                  choose(
                    e.target.checked
                      ? [...chosen, r.roomId]
                      : chosen.filter((x) => x !== r.roomId),
                  )
                }
              />
              <span>{r.room}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p>
        {room
          ? "Choose the dates. Guests cannot book this room, nor the entire villa, for these nights. All other dates stay open."
          : chosen.length || left
            ? "Guests cannot book these rooms, nor the entire villa, for these nights."
            : "Guests cannot book these nights."}
      </p>
      <Form
        value={{ startDate: day, endDate: addDays(day, 1) }}
        fields={[
          {
            name: "startDate",
            label: "First night",
            type: "date",
            required: true,
            min: today(),
          },
          {
            name: "endDate",
            label: "Open again on",
            type: "date",
            required: true,
            min: addDays(today(), 1),
          },
          {
            name: "reason",
            label: "Reason",
            max: 300,
            wide: true,
            empty: "",
          },
        ]}
        check={(v) =>
          v.endDate <= v.startDate
            ? "The dates must open again after the first night."
            : left && !chosen.length
              ? "Choose the rooms to close."
              : ""
        }
        submit="Close dates"
        onSubmit={async (v) => {
          await api(`/api/admin/properties/${villa.propertyId}/blocks`, {
            method: "POST",
            // No rooms means the entire villa, with rooms that are added later
            body: { ...v, roomIds: chosen.length < all.length ? chosen : [] },
          });
          done();
        }}
      />
    </Modal>
  );
}
