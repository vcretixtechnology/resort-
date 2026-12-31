import { useEffect, useRef, useState } from "react";
import { api, serverNow, siteConfig } from "../lib/api";
import { pay } from "../lib/pay";
import { rupees } from "../lib/format";
import { Notice, useAction } from "./ui";

function useTimeLeft(until) {
  const [left, set] = useState(null);
  useEffect(() => {
    if (!until) return;
    let timer,
      active = true;
    const tick = () => {
      const ms = Math.max(0, new Date(until) - serverNow());
      set(ms);
      if (ms === 0) clearInterval(timer);
    };
    // The answer also carries the server's clock
    siteConfig()
      .catch(() => {})
      .then(() => {
        if (!active) return;
        timer = setInterval(tick, 1000);
        tick();
      });
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [until]);
  return left;
}

/**
 * Pays for a held booking, or the balance of a confirmed one.
 * `changed` receives the booking again whenever its status may be different.
 */
export function Payment({ booking, changed, release, note }) {
  const held = booking.status === "HELD";
  const { busy, error, run } = useAction(),
    [advance, setAdvance] = useState(false),
    [message, say] = useState(note || ""),
    ref = useRef(null);
  const refresh = async () => changed(await api("/api/bookings/" + booking.id));
  const left = useTimeLeft(held ? booking.holdExpiresAt : null);
  const over = held && left === 0;
  // The backend first makes sure nothing was paid, then releases the rooms within a minute
  useEffect(() => {
    if (!over || busy) return;
    const check = () => refresh().catch(() => {});
    check();
    const timer = setInterval(check, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, busy, booking.id]);
  const split = held && booking.advanceDue < booking.total;
  const amount = held
    ? split && advance
      ? booking.advanceDue
      : booking.total
    : booking.balance;
  const start = () =>
    run(async () => {
      say("");
      // Razorpay opens in the page itself, underneath any open dialog
      const dialog = ref.current?.closest("dialog");
      try {
        const status = await pay(booking, {
          advanceOnly: advance,
          beforeOpen: () => {
            if (!dialog) return;
            dialog.dataset.paying = "1";
            dialog.close();
          },
          afterClose: () => {
            if (!dialog) return;
            dialog.showModal();
            delete dialog.dataset.paying;
          },
        });
        if (status === "closed")
          say("Payment was not completed. You can try again.");
        await refresh();
      } catch (e) {
        if (["HOLD_EXPIRED", "NOTHING_TO_PAY"].includes(e.code))
          await refresh().catch(() => {});
        throw e;
      }
    });
  return (
    <div className="payment" ref={ref}>
      <Notice good>{message}</Notice>
      {held && (
        <p className="hold" role="timer" aria-live="off">
          {over
            ? "The reservation time has run out. Checking your booking…"
            : left === null
              ? "Your rooms are reserved."
              : "Your rooms are reserved for " +
                Math.floor(left / 60000) +
                ":" +
                String(Math.floor(left / 1000) % 60).padStart(2, "0")}
        </p>
      )}
      {split && (
        <fieldset disabled={busy || over}>
          <legend>How much would you like to pay now?</legend>
          {[
            [false, "Full amount", booking.total],
            [true, "Advance, the rest later", booking.advanceDue],
          ].map(([value, text, price]) => (
            <label className="check" key={text}>
              <input
                type="radio"
                name="amount"
                checked={advance === value}
                onChange={() => setAdvance(value)}
              />
              <span>
                {text} · {rupees(price)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <Notice error={error} />
      <div className="formActions">
        {held && release && (
          <button
            className="line"
            disabled={busy}
            onClick={() => run(() => release(booking))}
          >
            Release and change
          </button>
        )}
        <button className="primary" disabled={busy || over} onClick={start}>
          {busy ? "Please wait…" : "Pay " + rupees(amount)}
        </button>
      </div>
    </div>
  );
}
