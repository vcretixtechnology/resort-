import { createLucideIcon, Mail, MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { contact as own, list } from "../data";
import { api } from "../lib/api";
import { useSession } from "../lib/auth";
import { date, PHONE, plural, today } from "../lib/format";
import { openVillas } from "../lib/villas";
import { Clip } from "./Film";
import { Form, Notice, useLoad } from "./ui";

export const useContent = () =>
  useLoad(() => api("/api/public/content"), []).data || {};

export function VillaExtras({ villa }) {
  const reviews = useLoad(
    (signal) =>
      villa
        ? api(`/api/public/properties/${villa.id}/reviews`, { signal })
        : undefined,
    [villa?.id],
  );
  const photos = villa?.media || [];
  return (
    <>
      {photos.length > 0 && (
        <section>
          <h2>Latest photos</h2>
          <div className="thumbs large">
            {photos.map((m) =>
              m.kind === "VIDEO" ? (
                <Clip key={m.id} of={["", m.altText]} own={m} />
              ) : (
                <img key={m.id} src={m.url} alt={m.altText} loading="lazy" />
              ),
            )}
          </div>
        </section>
      )}
      {reviews.data?.length > 0 && (
        <section>
          <h2>Guest reviews</h2>
          <p>
            {villa.rating} out of 5 from {plural(villa.reviewCount, "review")}
          </p>
          {reviews.data.map((r) => (
            <div className="review" key={r.id}>
              <strong>
                {r.guest || "Guest"} · {plural(r.rating, "star")}
              </strong>
              <small>{date(r.createdAt.slice(0, 10))}</small>
              {r.comment && <p>{r.comment}</p>}
              {r.reply && <p className="reply">Our reply: {r.reply}</p>}
            </div>
          ))}
        </section>
      )}
    </>
  );
}

// Lucide has no signs of companies: these two are drawn in its style
const Instagram = createLucideIcon("instagram", [
  [
    "rect",
    { x: "2", y: "2", width: "20", height: "20", rx: "5.5", key: "frame" },
  ],
  ["circle", { cx: "12", cy: "12", r: "4.2", key: "lens" }],
  ["path", { d: "M17.4 6.6h.01", key: "light" }],
]);
const WhatsApp = createLucideIcon("whatsapp", [
  [
    "path",
    {
      d: "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719",
      key: "bubble",
    },
  ],
  [
    "path",
    {
      d: "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384",
      transform: "translate(6.7 6.5) scale(.46)",
      fill: "currentColor",
      stroke: "none",
      key: "receiver",
    },
  ],
]);

export const digits = (x) => x.replace(/[^\d+]/g, "");
/** A chat with this number, with the text already written in it. */
export const chat = (number, text) =>
  "https://wa.me/" +
  // Indian numbers are often written without the country: 98765 43210 or 098765 43210
  digits(number)
    .replace(/^\+/, "")
    .replace(/^0?(\d{10})$/, "91$1") +
  (text ? "?text=" + encodeURIComponent(text) : "");

/** Phones, WhatsApp and Instagram with their signs. What the desk has saved goes before the details in data.js. */
export function ContactDetails({ saved }) {
  const contact = { ...own, ...saved };
  const away = { target: "_blank", rel: "noreferrer" };
  return (
    <ul className="contactDetails">
      {[
        [contact.phone, contact.whatsapp],
        [contact.secondPhone, contact.secondWhatsapp],
      ].map(
        ([phone, whatsapp], i) =>
          (phone || whatsapp) && (
            <li key={i}>
              {phone && (
                <a href={"tel:" + digits(phone)}>
                  <Phone aria-hidden="true" />
                  {phone}
                </a>
              )}
              {whatsapp && (
                <a
                  href={chat(whatsapp)}
                  aria-label={"WhatsApp " + whatsapp}
                  {...away}
                >
                  <WhatsApp aria-hidden="true" />
                  WhatsApp
                </a>
              )}
            </li>
          ),
      )}
      {contact.instagram && (
        <li>
          <a href={contact.instagram} {...away}>
            <Instagram aria-hidden="true" />
            Instagram
          </a>
        </li>
      )}
      {contact.email && (
        <li>
          <a href={"mailto:" + contact.email}>
            <Mail aria-hidden="true" />
            {contact.email}
          </a>
        </li>
      )}
      {contact.address && (
        <li>
          <MapPin aria-hidden="true" />
          {contact.address}
        </li>
      )}
    </ul>
  );
}

/**
 * "Send your query": it arrives in the admin panel under Queries, and WhatsApp opens with the same words. In the chat
 * (`message` is given) WhatsApp is only offered, so that the conversation stays in view.
 */
export function EnquiryForm({ saved, message }) {
  const session = useSession(),
    inChat = message !== undefined,
    [sent, set] = useState(null);
  if (sent)
    return (
      <Notice good>
        {sent.stored &&
          `We have your query and will answer you on ${sent.phone}. `}
        {!inChat &&
          (sent.stored
            ? "WhatsApp opens with the same message: press Send there too. "
            : "WhatsApp opens with your message. Press Send there and we will answer you. ")}
        <a className="line" href={sent.link} target="_blank" rel="noreferrer">
          {inChat ? "Send it on WhatsApp too" : "Open WhatsApp again"}
        </a>
      </Notice>
    );
  return (
    <Form
      key={session.profile?.id || "visitor"}
      value={{ ...session.profile, message }}
      fields={[
        {
          name: "fullName",
          label: "Name",
          required: true,
          max: 120,
          pattern: ".*\\S.*",
          autoComplete: "name",
        },
        {
          name: "phone",
          label: "Phone number",
          type: "tel",
          required: true,
          max: 20,
          pattern: PHONE,
          title: "Digits, spaces and an optional + at the start",
          autoComplete: "tel",
        },
        {
          name: "villa",
          label: "Villa",
          type: "select",
          options: [
            ["", "Not decided yet"],
            ...list.map((v) => [v.name, v.name]),
          ],
        },
        ...(inChat
          ? []
          : [
              {
                name: "date",
                label: "Date (optional)",
                type: "date",
                min: today(),
              },
            ]),
        {
          name: "message",
          label: "Your query",
          type: "area",
          required: true,
          max: 1500,
        },
      ]}
      submit="Send your query"
      onSubmit={async (v) => {
        const link = chat(
          saved?.whatsapp || own.whatsapp,
          [
            "Hello ECR Beach Stays,",
            "Name: " + v.fullName,
            "Phone: " + v.phone,
            "Villa: " + (v.villa || "Not decided yet"),
            v.date && "Date: " + date(v.date),
            "Message: " + v.message,
          ]
            .filter(Boolean)
            .join("\n"),
        );
        // Opened at once: a browser blocks windows that come later
        if (!inChat) window.open(link, "_blank", "noopener");
        try {
          const villa = list.find((x) => x.name === v.villa);
          const open = villa ? await openVillas().catch(() => ({})) : {};
          await api("/api/public/queries", {
            method: "POST",
            body: {
              propertyId: open[villa?.slug]?.id || null,
              name: v.fullName,
              phone: v.phone,
              message: [
                v.message,
                villa && !open[villa.slug] && "Villa: " + villa.name,
                v.date && "Date: " + date(v.date),
              ]
                .filter(Boolean)
                .join("\n"),
            },
          });
          set({ link, phone: v.phone, stored: true });
        } catch (error) {
          // WhatsApp has the message already. In the chat the guest hears what went wrong and can try again.
          if (inChat) throw error;
          set({ link });
        }
      }}
    />
  );
}

export const policies = [
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["/cancellation", "Cancellation"],
];
export const PolicyLinks = () => (
  <p className="policies">
    {policies.map(([url, title]) => (
      <a key={url} href={url}>
        {title}
      </a>
    ))}
  </p>
);
/** Before booking and registering. The pages open in a new tab, so that nothing chosen or written is lost. */
export const Accept = ({ doing }) => (
  <small className="accept">
    By {doing} you accept our{" "}
    {policies.map(([url, title], i) => (
      <span key={url}>
        {["", ", ", " and "][i]}
        <a href={url} target="_blank" rel="noreferrer">
          {title}
        </a>
      </span>
    ))}
    .
  </small>
);
