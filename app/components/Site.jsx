"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { onCLS, onINP, onLCP } from "web-vitals";
import {
  CalendarCheck,
  House,
  Images,
  Info,
  Menu,
  Phone,
  TreePalm,
  X,
} from "lucide-react";
import { brand, list } from "../data";
import { inOwnWords, welcome } from "../lib/villas";
import { useBooking, useOpenVillas } from "./Booking";
import { Clip } from "./Film";
import { Intro } from "./Intro";
import { Logo } from "./ui";
import {
  Photo,
  Place,
  Prices,
  Rising,
  Show,
  Villa,
  Villas,
  Welcome,
} from "./Villas";
import {
  ContactDetails,
  EnquiryForm,
  policies,
  PolicyLinks,
  useContent,
  VillaExtras,
} from "./Visit";
// Guests never download the admin panel, and the public pages never download the account
const Account = dynamic(() => import("./Account"));
const Admin = dynamic(() => import("./Admin"));
const Guide = dynamic(() => import("./Guide"));
const Gallery = dynamic(() => import("./Gallery"));
const About = dynamic(() => import("./About"));
const Area = dynamic(() => import("./Area"));
const Policy = dynamic(() => import("./Policies"));
const Chat = dynamic(() => import("./Chat"), { ssr: false });
const links = [
  ["Home", "/", House],
  ["Villas", "/villas", TreePalm],
  ["Gallery", "/gallery", Images],
  ["About Us", "/about", Info],
  ["Contact", "/contact", Phone],
  ["Track Your Booking", "/account", CalendarCheck],
];

/** `area` is the place of this page, or of the villa on it (areas.js). */
export default function Site({ route, area }) {
  if (route === "admin") return <Admin />;
  return (
    <>
      {route === "account" ? <Account /> : <Pages route={route} area={area} />}
      <Chat />
    </>
  );
}
function Pages({ route, area }) {
  const current = list.find((v) => route === "villas/" + v.slug),
    contact = route === "contact";
  const [step, open] = useState(""),
    dialog = useRef(null);
  const booking = useBooking(current, step, open),
    prices = useOpenVillas(),
    content = useContent();
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_QA)
      for (const measure of [onLCP, onINP, onCLS])
        measure(({ name, value }) => console.info("metric", name, value), {
          reportAllChanges: true,
        });
    if (route === "booking") open("Select villa");
  }, [route]);
  useEffect(() => {
    if (step) {
      if (!dialog.current?.open) dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
      dialog.current?.querySelector("h2")?.focus();
    } else dialog.current?.close();
  }, [step]);
  const nav = links.map(([name, url, Icon]) => (
    <a
      key={url}
      href={url}
      aria-current={url === "/" + route ? "page" : undefined}
    >
      <Icon />
      {name}
    </a>
  ));
  return (
    <>
      <header
        className={!route || area || route === "about" ? "over" : undefined}
      >
        <Logo />
        <nav>{nav}</nav>
        <div className="actions">
          <button className="reserve" onClick={() => booking.book(current)}>
            Book Your Stay
          </button>
          <button
            aria-label="Menu"
            className="menu"
            onClick={() => open("Menu")}
          >
            <Menu />
          </button>
        </div>
      </header>
      <main>
        {current ? (
          <>
            <div className="first own" id={current.slug}>
              <Villa
                villa={inOwnWords(current, content.home)}
                price={prices[current.slug]}
              >
                <button className="solid" onClick={() => booking.book(current)}>
                  Book This Villa
                </button>
              </Villa>
              {booking.panel}
            </div>
            <Prices of={booking.villa} loading={booking.loading} />
            <section id="location">
              <h2>Location</h2>
              <Place of={current} />
              <p>
                {current.name}
                {current.also && `, also known as ${current.also},`} is in{" "}
                {current.place} on the East Coast Road (ECR), south of Chennai.{" "}
                <a href={"/" + area.slug}>{area.title}</a>
              </p>
            </section>
            <section id="rooms">
              <h2>Take a look around {current.name}</h2>
              <div className="rooms">
                {current.rooms.map((x) => (
                  <figure key={x[0]}>
                    <Clip of={x} style={{ objectPosition: x[2] }} />
                    <figcaption>{x[1]}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
            <section id="photos">
              <h2>Photos of {current.name}</h2>
              <div className="album">
                {current.photos.slice(1).map((x) => (
                  <figure key={x[0]}>
                    <Photo
                      of={x}
                      alt={x[1] + ", " + current.name}
                      sizes="(max-width: 700px) 92vw, 31vw"
                    />
                    <figcaption>{x[1]}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
            <VillaExtras villa={booking.villa} />
            <section>
              <h2>The other villas</h2>
              <div className="others">
                {list
                  .filter((v) => v !== current)
                  .map((v) => (
                    <a key={v.slug} href={"/villas/" + v.slug}>
                      <Photo
                        of={v.photos[0]}
                        alt=""
                        sizes="(max-width: 700px) 46vw, 15vw"
                      />
                      <span className="plate">{v.name}</span>
                    </a>
                  ))}
              </div>
            </section>
          </>
        ) : area ? (
          <Area
            of={area}
            prices={prices}
            book={booking.book}
            home={content.home}
          />
        ) : route === "gallery" ? (
          <Gallery />
        ) : route === "about" ? (
          <About contact={content.contact} />
        ) : policies.some(([url]) => url === "/" + route) ? (
          <Policy name={route} contact={content.contact} />
        ) : contact ? (
          <section className="contact">
            <div>
              <h1>Contact</h1>
              <p>
                Call us, or send your query with this form. We answer you on
                WhatsApp or by phone.
              </p>
              <ContactDetails saved={content.contact} />
              <button className="line" onClick={() => open("Guide")}>
                Open guide
              </button>
              <h2>Send your query</h2>
              <EnquiryForm saved={content.contact} />
              <PolicyLinks />
            </div>
            <Show sizes="(max-width: 900px) 92vw, 42vw" />
          </section>
        ) : (
          <>
            {!route && (
              <div className="first">
                <Intro />
                <div className="headline">
                  <h1>
                    <Rising>{brand}</Rising>
                  </h1>
                  <p className="places">
                    <a href="/resorts-in-ecr-chennai">ECR</a>,{" "}
                    <a href="/resorts-in-kovalam">Kovalam</a> and{" "}
                    <a href="/villas-in-nemmeli">Nemmeli</a>
                  </p>
                </div>
                {booking.panel}
              </div>
            )}
            <Welcome title={route ? "h1" : "h2"}>
              <p>{content.home?.welcome || welcome}</p>
              {content.announcement?.text && (
                <p className="notice good">{content.announcement.text}</p>
              )}
            </Welcome>
            <Villas prices={prices} book={booking.book} home={content.home} />
          </>
        )}
      </main>
      <footer>
        <Logo />
      </footer>
      <dialog
        aria-label={step}
        ref={dialog}
        onClose={(e) => {
          // React also reports the photos of a room that close over this window
          if (e.target !== dialog.current) return;
          // Closed for a moment while Razorpay's own window is open
          if (!e.currentTarget.dataset.paying) open("");
        }}
        onClick={(e) => {
          if (e.target === dialog.current) open("");
        }}
      >
        <div className="inside">
          <button className="close" aria-label="Close" onClick={() => open("")}>
            <X />
          </button>
          <h2 tabIndex={-1}>{step}</h2>
          {step === "Menu" ? (
            <div className="stack">{nav}</div>
          ) : step === "Guide" ? (
            <Guide />
          ) : (
            booking.body
          )}
        </div>
      </dialog>
    </>
  );
}
