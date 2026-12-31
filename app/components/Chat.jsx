import { Component, useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import { answer, hello, siteWords, starters } from "../lib/answers";
import { addDays, date, today } from "../lib/format";
import { ContactDetails, EnquiryForm } from "./Visit";

/** The cat in layers, [picture, depth]: the ears stand behind the head, the face on the glass, the microphone in front. */
const layers = [
  ["back", -0.11],
  ["head", 0],
  ["cheeks", 0.07],
  ["eyes", 0.1],
  ["mouth", 0.1],
  ["mic", 0.18],
];
/** It looks around by itself and follows the mouse; `talking` moves the mouth. */
function Cat({ talking }) {
  const ref = useRef(null);
  useEffect(() => {
    if (
      !matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)")
        .matches
    )
      return;
    let frame = 0;
    const follow = (e) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        const x = (e.clientX - box.x - box.width / 2) / innerWidth,
          y = (e.clientY - box.y - box.height / 2) / innerHeight;
        ref.current.style.transform = `rotateX(${(-y * 22).toFixed(1)}deg) rotateY(${(x * 34).toFixed(1)}deg)`;
      });
    };
    addEventListener("pointermove", follow, { passive: true });
    return () => {
      removeEventListener("pointermove", follow);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <span className={"cat" + (talking ? " talking" : "")} aria-hidden="true">
      <span ref={ref}>
        <span>
          {layers.map(([name, z]) => (
            <img
              key={name}
              className={/eyes|mouth/.test(name) ? name : undefined}
              src={`/design/cat/${name}.webp`}
              style={{ "--z": z }}
              alt=""
              draggable="false"
            />
          ))}
        </span>
      </span>
    </span>
  );
}

const KEY = "chat";
/** The conversation goes along from page to page and ends with the visit. */
const saved = () => {
  try {
    const { messages, ...state } =
      JSON.parse(sessionStorage.getItem(KEY)) || {};
    return {
      ...state,
      messages: Array.isArray(messages)
        ? messages.filter((m) => typeof m?.text === "string")
        : undefined,
    };
  } catch {
    return {};
  }
};
const save = (state) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Without storage the conversation starts anew on every page
  }
};
/** Where a booking bar or the button of a form stands in the corner, the cat sits above it. */
function useSeat(ref, away) {
  useEffect(() => {
    if (away) return;
    let frame = 0;
    const words = document.createRange();
    const sit = () => {
      frame = 0;
      const cat = ref.current,
        bar = document.querySelector("main .bar")?.getBoundingClientRect();
      if (!cat) return;
      const { left, height } = cat.getBoundingClientRect(),
        rest = innerHeight - 18;
      let up =
        bar && bar.bottom > rest - height - 8 && bar.top < innerHeight
          ? innerHeight - bar.top - 6
          : 0;
      // Nor may it cover the words of a button
      for (const button of document.querySelectorAll(
        "main :is(form, .payment) .primary",
      )) {
        words.selectNodeContents(button);
        const text = words.getBoundingClientRect();
        if (
          text.right > left &&
          text.bottom > rest - up - height &&
          text.top < rest - up
        )
          up = innerHeight - button.getBoundingClientRect().top - 6;
      }
      cat.style.transform = up ? `translateY(${-Math.round(up)}px)` : "";
    };
    const soon = () => (frame ||= requestAnimationFrame(sit));
    sit();
    // The bar may come in later than the chat
    const later = setInterval(soon, 1000);
    addEventListener("scroll", soon, { passive: true });
    addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(later);
      removeEventListener("scroll", soon);
      removeEventListener("resize", soon);
    };
  }, [ref, away]);
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The dates for an answer; `villa` is empty for all of them, `room` asks about couple rooms by the day. */
function Dates({ villa, room, send }) {
  const [from, set] = useState(addDays(today(), 1));
  return (
    <form
      className="dates"
      onSubmit={(e) => {
        e.preventDefault();
        const to = e.currentTarget.to?.value,
          where = villa || (room ? "all villas" : "All villas");
        send(
          room
            ? `Couple room, ${where}, ${date(from)}`
            : `${where}, ${date(from)} to ${date(to)}`,
        );
      }}
    >
      <label>
        {room ? "Date" : "Check-in"}
        <input
          type="date"
          name="from"
          required
          min={today()}
          value={from}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {!room && (
        <label>
          Check-out
          <input
            key={from}
            type="date"
            name="to"
            required
            min={from ? addDays(from, 1) : undefined}
            defaultValue={from ? addDays(from, 1) : ""}
          />
        </label>
      )}
      <button className="primary">Check</button>
    </form>
  );
}

function Talk() {
  const [state, set] = useState(saved),
    [busy, setBusy] = useState(false),
    [contact, setContact] = useState();
  const log = useRef(null),
    cat = useRef(null),
    corner = useRef(null),
    input = useRef(null);
  const { open, hidden, memory, messages = [hello()] } = state;
  const change = (part) =>
    set((s) => {
      const next = { ...s, ...(typeof part === "function" ? part(s) : part) };
      save(next);
      return next;
    });
  const add = (...more) =>
    change((s) => ({
      messages: [...(s.messages || [hello()]), ...more].slice(-40),
    }));
  useEffect(() => {
    if (!open) return;
    siteWords().then(
      (words) => setContact(words?.contact),
      () => {}, // The numbers of the website stand there as well
    );
    // A keyboard would cover half of a phone
    if (matchMedia("(hover: hover)").matches) input.current?.focus();
  }, [open]);
  useEffect(() => {
    // The question stays in view above a long answer
    const last = log.current?.querySelector(".mine:nth-last-child(-n + 2)");
    if (last) last.scrollIntoView({ block: "start" });
    else log.current?.scrollTo(0, log.current.scrollHeight);
  }, [open, messages.length, busy]);
  useSeat(corner, open || hidden);
  if (hidden) return null;

  async function send(text) {
    text = text.trim().slice(0, 500);
    if (!text || busy) return;
    add({ mine: true, text });
    setBusy(true);
    // A short moment, so that the answer is seen coming in
    const [reply] = await Promise.all([answer(text, memory), wait(450)]);
    change({ memory: reply.memory });
    add({ text: reply.text, acts: reply.acts });
    setBusy(false);
  }
  const press = (act) =>
    act.ask
      ? send(act.ask)
      : act.dates !== undefined
        ? add({
            text: "Which dates do you want?",
            acts: [{ ...act, name: undefined }],
          })
        : add({
            text: "Write your query here. It goes to the owner.",
            acts: [{ form: act.query }],
          });
  const close = () => {
    change({ open: false });
    requestAnimationFrame(() => cat.current?.focus());
  };
  // Not a component of its own: a form must keep what is typed when the conversation goes on
  const show = (act, key) =>
    act.contact ? (
      <ContactDetails key={key} saved={contact} />
    ) : act.form !== undefined ? (
      <EnquiryForm key={key} saved={contact} message={act.form} />
    ) : act.dates !== undefined && !act.name ? (
      <Dates key={key} villa={act.dates} room={act.room} send={send} />
    ) : act.href ? (
      <a
        key={key}
        className="chip"
        href={act.href}
        {...(act.href.startsWith("http") && {
          target: "_blank",
          rel: "noreferrer",
        })}
      >
        {act.name}
      </a>
    ) : (
      <button
        key={key}
        className="chip"
        disabled={busy}
        onClick={() => press(act)}
      >
        {act.name}
      </button>
    );
  if (!open)
    return (
      <div className="chat" ref={corner}>
        <button
          ref={cat}
          className="wake"
          aria-label="Chat with us"
          onClick={() => change({ open: true })}
        >
          <Cat />
        </button>
        <button
          className="hide"
          aria-label="Hide the chat helper"
          onClick={() => change({ hidden: true })}
        >
          <X />
        </button>
      </div>
    );
  return (
    <section
      className="chat open"
      role="dialog"
      aria-label="Chat"
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="chatTop">
        <Cat talking={busy} />
        <strong>
          Ask us
          <small>Automatic answers, day and night</small>
        </strong>
        <button aria-label="Close the chat" onClick={close}>
          <X />
        </button>
      </div>
      <div className="said" ref={log} role="log" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={m.mine ? "mine" : undefined}>
            <p>{m.text}</p>
            {m.acts?.length > 0 && (
              <div className="acts">{m.acts.map(show)}</div>
            )}
          </div>
        ))}
        {busy && (
          <div className="busy" aria-label="Checking">
            <i />
            <i />
            <i />
          </div>
        )}
      </div>
      <div className="starters">{starters.map(show)}</div>
      <form
        className="say"
        onSubmit={(e) => {
          e.preventDefault();
          send(input.current.value);
          e.currentTarget.reset();
        }}
      >
        <input
          ref={input}
          name="question"
          aria-label="Your question"
          placeholder="Ask about price, dates, rooms"
          autoComplete="off"
          maxLength={500}
        />
        <button aria-label="Send">
          <Send />
        </button>
      </form>
    </section>
  );
}

/** Whatever happens in the chat, the page around it stays as it is: at worst the chat starts anew. */
export default class Chat extends Component {
  state = { failed: 0 };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error) {
    console.warn("The chat starts anew:", error?.message);
    save({});
    if (this.state.failed < 2)
      this.setState((s) => ({ broken: false, failed: s.failed + 1 }));
  }
  render() {
    return this.state.broken ? null : <Talk key={this.state.failed} />;
  }
}
