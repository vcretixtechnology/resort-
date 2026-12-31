import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { cancelling, list } from "../data";
import { rupees } from "../lib/format";
import { Choices, useOpenVillas } from "./Booking";
import { ContactDetails, EnquiryForm, useContent } from "./Visit";

/** Answers common questions in English and Tamil, with the owner's own questions and answers. */
export default function Guide() {
  const [ta, set] = useState(false),
    [messages, add] = useState([]),
    [writing, write] = useState(false),
    log = useRef(null);
  const open = useOpenVillas(),
    content = useContent(),
    answers = content.concierge?.items || [];
  const nightly = (v) =>
    ta
      ? "ஒரு இரவுக்கு " + rupees(open[v.slug].fromPrice) + " முதல்"
      : "from " + rupees(open[v.slug].fromPrice) + " a night";
  const prices = list
    .filter((v) => open[v.slug]?.fromPrice != null)
    .map((v) => v.name + ": " + nightly(v))
    .join("\n");
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  function ask(q) {
    if (!q.trim()) return;
    const text = q.toLowerCase(),
      known = answers.find((x) => x.question.toLowerCase() === text),
      v = list.find((v) => text.includes(v.name.toLowerCase()));
    const reply = known
      ? known.answer
      : v
        ? v.name +
          ": " +
          v.features.join(", ") +
          (open[v.slug]?.fromPrice != null ? "\n" + nightly(v) : "")
        : /vnct/i.test(q)
          ? ta
            ? "VNCT Villa 28 மற்றும் Row Villa 35 இரண்டிலும் நீச்சல் குளம் இல்லை."
            : "VNCT Villa 28 and Row Villa 35 are two separate houses. Neither has a swimming pool."
          : /price|cost|rate|விலை/i.test(q)
            ? prices ||
              (ta
                ? "கட்டணங்கள் இன்னும் வெளியிடப்படவில்லை. எங்களுக்கு எழுதுங்கள்."
                : "Prices are not published yet. Write to us and we will tell you.")
            : /book|பதிவு/i.test(q)
              ? ta
                ? "Book Your Stay பகுதியில் வில்லா, தேதிகள் மற்றும் விருந்தினர்களைத் தேர்ந்தெடுக்கவும்."
                : "Choose a villa, dates and guests in Book Your Stay. You see what is free and the full price before you pay."
              : /polic|check-?in|check-?out|time|cancel/i.test(q)
                ? "You see the check-in times and house rules of a villa in Book Your Stay, before you pay. " +
                  cancelling
                : /human|support|help|contact|உதவி/i.test(q)
                  ? ta
                    ? "கீழே உள்ள படிவத்தில் எழுதுங்கள். வாட்ஸ்அப்பில் பதில் அளிப்போம்."
                    : "Write to us in the form below. It opens WhatsApp with your message."
                  : /villa|வில்லா|pool|amenit/i.test(q)
                    ? ta
                      ? "வில்லாவைத் தேர்ந்தெடுக்கவும்."
                      : "Choose a villa below for photographs and features."
                    : ta
                      ? "இதற்கான பதில் என்னிடம் இல்லை. கீழே எங்களுக்கு எழுதுங்கள்."
                      : "I do not have an answer to that. Write to us below. It opens WhatsApp with your message.";
    if (
      /human|support|help|contact|உதவி/i.test(q) ||
      /^I do not|^இதற்கான/.test(reply)
    )
      write(true);
    add([...messages, q, reply]);
  }
  return (
    <>
      <select
        aria-label="Language"
        onChange={(e) => {
          set(!!e.target.selectedIndex);
          add([]);
        }}
      >
        <option>English</option>
        <option>தமிழ்</option>
      </select>
      <p>
        {ta
          ? "தானியங்கி வழிகாட்டி. நாங்கள் வாட்ஸ்அப்பில் பதில் அளிப்போம்"
          : "Automatic guide. We answer messages on WhatsApp."}
      </p>
      <div ref={log} className="log" aria-live="polite">
        {messages.map((m, i) => (
          <p key={i}>{m}</p>
        ))}
      </div>
      <div className="filters">
        {(ta
          ? ["வில்லா", "விலை", "பதிவு", "உதவி"]
          : [
              "Villas",
              "Prices",
              "Booking",
              "Guest policies",
              "Check-in times",
              "Human support",
              ...answers.map((x) => x.question),
            ]
        ).map((k) => (
          <button key={k} onClick={() => ask(k)}>
            {k}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          ask(e.currentTarget.q.value);
          e.currentTarget.reset();
        }}
      >
        <input
          name="q"
          aria-label="Message"
          placeholder={ta ? "கேள்வி" : "Ask about a villa"}
        />
        <button aria-label="Send">
          <Send />
        </button>
      </form>
      {writing && (
        <>
          <ContactDetails saved={content.contact} />
          <EnquiryForm saved={content.contact} />
        </>
      )}
      <Choices />
    </>
  );
}
