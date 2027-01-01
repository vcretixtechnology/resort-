import { useEffect, useRef, useState } from "react";
import {
  BedDouble,
  Cctv,
  ChessKnight,
  CircleParking,
  CookingPot,
  Dices,
  Fence,
  Grid2x2,
  Heart,
  MapPin,
  Projector,
  Refrigerator,
  Snowflake,
  Sofa,
  Speaker,
  Sunset as Evening,
  Tent,
  TreePalm,
  Trophy,
  Tv,
  Users,
  Utensils,
  Volleyball,
  WashingMachine,
  WavesLadder,
  Wifi,
} from "lucide-react";
import { clip, film, list, photo, wideFilm, widths } from "../data";
import { Loading } from "./ui";
import { clock, plural, rupees } from "../lib/format";
import {
  guestsIncluded,
  inOwnWords,
  roomMost,
  visitHours,
  weekPrices,
  wholeStay,
} from "../lib/villas";
import { Clip, upright } from "./Film";
import { fromPrice } from "./Booking";
import { Sunset } from "./Sunset";

export const Photo = ({ of, sizes: size, ...rest }) => (
  <img
    src={photo(of, 1600)}
    srcSet={widths.map((w) => `${photo(of, w)} ${w}w`).join(", ")}
    sizes={size}
    alt={of[1]}
    loading="lazy"
    {...rest}
  />
);

// The photo of each villa in the show: the front, or a better one by its place in `photos`
const best = { "white-villa": 2, "anu-garden": 1, "chess-villa": 1 };

/** One photo of every villa after another, on and on, with its name. The next one waits unseen until it has loaded. */
export function Show(props) {
  const [at, go] = useState(0),
    next = useRef(null),
    count = list.length;
  useEffect(() => {
    const turn = setInterval(() => {
      if (!document.hidden && next.current?.complete)
        go((n) => (n + 1) % count);
    }, 4000);
    return () => clearInterval(turn);
  }, [count]);
  return (
    <figure className="show">
      <div>
        {[at + count - 1, at, at + 1].map((n, i) => {
          const v = list[n % count];
          return (
            <Photo
              key={v.slug}
              of={v.photos[best[v.slug] || 0]}
              ref={i === 2 ? next : undefined}
              className={["before", "now", "next"][i]}
              aria-hidden={i !== 1}
              loading={i ? "eager" : "lazy"}
              {...props}
            />
          );
        })}
      </div>
      <figcaption>{list[at].name}</figcaption>
    </figure>
  );
}

export const filmOf = (v) => [film(v), "Film of " + v.name];

/** What a night costs, as soon as the prices are known. */
const Cost = ({ of }) =>
  of && (
    <p className="cost">
      {fromPrice(of)}
      {of.rating && ", rated " + of.rating + " out of 5"}
    </p>
  );
/** The picture beside a feature: the first one whose words are in its name. */
const signs = [
  [/\bpool\b/i, WavesLadder],
  [/\bbed/i, BedDouble],
  [/kitchen/i, CookingPot],
  [/fridge/i, Refrigerator],
  [/washing/i, WashingMachine],
  [/dining/i, Utensils],
  [/living|sofa/i, Sofa],
  [/air.condition/i, Snowflake],
  [/projector/i, Projector],
  [/\bcctv\b/i, Cctv],
  [/\btv\b/i, Tv],
  [/wi-?fi/i, Wifi],
  [/parking/i, CircleParking],
  [/speaker/i, Speaker],
  [/volleyball/i, Volleyball],
  [/chess/i, ChessKnight],
  [/carrom/i, Dices],
  [/badminton|\bbat\b/i, Trophy],
  [/couples/i, Heart],
  [/families|bachelors/i, Users],
  [/balcony/i, Fence],
  [/roof/i, Evening],
  [/patio/i, Grid2x2],
  [/pavilion/i, Tent],
  [/./, TreePalm],
];
export const Sign = ({ of }) => {
  const Icon = signs.find(([words]) => words.test(of))[1];
  return <Icon aria-hidden="true" />;
};

/** Where a villa is; a press opens it on Google Maps. */
export const Place = ({ of: v }) => (
  <a className="place" href={v.map} target="_blank" rel="noreferrer">
    <MapPin aria-hidden="true" />
    <span>
      {v.place}, ECR <small>Open in Google Maps</small>
    </span>
  </a>
);

/** A villa's film over the whole first screen, wide for computers and upright for phones. */
export function Backdrop({ villa: v }) {
  const [name, choose] = useState();
  useEffect(() => {
    const phone = matchMedia(upright),
      pick = () => choose(phone.matches ? film(v) : wideFilm(v));
    pick();
    phone.addEventListener("change", pick);
    return () => phone.removeEventListener("change", pick);
  }, [v]);
  return (
    <div className="film">
      <picture>
        <source media={upright} srcSet={clip(film(v), "webp")} />
        <img alt="" fetchPriority="high" src={clip(wideFilm(v), "webp")} />
      </picture>
      {name && (
        <Clip key={name} of={[name, "Film of " + v.name]} poster={undefined} />
      )}
    </div>
  );
}

/** Prices, times, guests and facilities on a villa's own page, all of them from the admin panel. */
export function Prices({ of: p, loading }) {
  const [first, answered] = useState(true);
  useEffect(() => {
    if (!loading) answered(false);
  }, [loading]);
  // Keeps the place of the prices until they come, so that the rooms below do not jump
  if (!p)
    return loading && first ? (
      <section id="prices">
        <h2>Prices and facilities</h2>
        <div className="words waiting">
          <Loading />
        </div>
      </section>
    ) : null;
  return (
    <section id="prices">
      <h2>Prices and facilities</h2>
      <div className="words">
        {p.wholeBookingEnabled && (
          <div>
            <h3>Entire villa, a night</h3>
            <ul className="costs">
              {weekPrices(p).map(([nights, { price, guests }]) => (
                <li key={nights}>
                  <span>
                    {nights}
                    {guests !== p.baseGuests && (
                      <small>{plural(guests, "guest")} included</small>
                    )}
                  </span>
                  <strong>{rupees(price)}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h3>Times and guests</h3>
          <ul className="costs">
            <li>
              Check-in <strong>{clock(p.checkInTime)}</strong>
            </li>
            <li>
              Check-out <strong>{clock(p.checkOutTime)}</strong>
            </li>
            {p.dayPrice != null && (
              <li>
                <span>
                  Couples, by the day
                  <small>{visitHours(p)}</small>
                </span>
                <strong>{rupees(p.dayPrice)} a room</strong>
              </li>
            )}
            <li>
              <span>
                {guestsIncluded(p)}
                <small>
                  Up to {plural(wholeStay(p, []).most, "guest")}. More:{" "}
                  <a href="/contact">contact us</a>
                </small>
              </span>
            </li>
            {p.extraAdultPrice > 0 && (
              <li>
                <span>
                  Each extra guest
                  <small>
                    {p.dayPrice != null
                      ? `A night, or the day in a couple room (up to ${roomMost(p)} guests)`
                      : "A night"}
                  </small>
                </span>
                <strong>{rupees(p.extraAdultPrice)}</strong>
              </li>
            )}
          </ul>
        </div>
        {p.amenities?.length > 0 && (
          <div>
            <h3>Facilities</h3>
            <ul className="facilities">
              {p.amenities.map((x) => (
                <li key={x}>
                  <Sign of={x} />
                  {x}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** The first screen of a villa's own page: its film, and its name and the words about it over the film. */
export function Villa({ villa: v, price, children }) {
  return (
    <>
      <Backdrop villa={v} />
      <div className="headline">
        <h1>
          <Rising>{v.name}</Rising>
        </h1>
        <p>{v.story}</p>
        <ul>
          {v.features.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <Cost of={price} />
        <div className="acts">{children}</div>
      </div>
    </>
  );
}

/** A part of the page that "waits" until it is reached for the first time and is "here" while it is on the screen. */
export function Arriving({ className, ...rest }) {
  const ref = useRef(null),
    [state, see] = useState("");
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([e]) =>
        see((was) =>
          e.isIntersecting
            ? "here"
            : was === "here" || e.boundingClientRect.top < 0
              ? ""
              : "waits",
        ),
      { rootMargin: "0px 0px -22% 0px" },
    );
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return <section ref={ref} className={`${className} ${state}`} {...rest} />;
}
/** Words that rise into their line, one after another. The last ones (`soft`) are set in the slanted letters. */
export const Rising = ({ children, soft = 1 }) =>
  children.split(" ").map((word, i, all) => (
    <span key={i} className={i < all.length - soft ? undefined : "soft"}>
      <span style={{ "--turn": i }}>{word}</span>{" "}
    </span>
  ));

/** One villa on the home page: its name, its film, two photos beside it and three columns of details underneath. */
function House({ villa: v, price, side, book }) {
  const to = "/villas/" + v.slug,
    [one, two] = v.photos.slice(1, 3);
  return (
    <Arriving className={"house " + side} id={v.slug}>
      <h2>
        <Rising>{v.name}</Rising>
      </h2>
      <a className="front" href={to} tabIndex={-1} aria-hidden="true">
        <Clip of={filmOf(v)} />
      </a>
      <figure className="one">
        <Photo
          of={one}
          alt={one[1] + ", " + v.name}
          sizes="(max-width: 900px) 48vw, 26vw"
        />
        <figcaption>{one[1]}</figcaption>
      </figure>
      <figure className="two">
        <Photo
          of={two}
          alt={two[1] + ", " + v.name}
          sizes="(max-width: 900px) 48vw, 26vw"
        />
        <figcaption>{two[1]}</figcaption>
      </figure>
      <div className="words">
        <div>
          <h3>About the villa</h3>
          <p>{v.story}</p>
          <h3>Location</h3>
          <Place of={v} />
        </div>
        <div>
          <h3>Features</h3>
          <ul>
            {v.features.map((x) => (
              <li key={x}>
                <Sign of={x} />
                {x}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Your stay</h3>
          <Cost of={price} />
          {price && <p className="cost">{guestsIncluded(price)}</p>}
          <div className="acts">
            <a className="solid" href={to}>
              See {v.name}
            </a>
            <button className="thread" onClick={() => book(v)}>
              Check dates
            </button>
          </div>
        </div>
      </div>
    </Arriving>
  );
}

export const Welcome = ({ title: Title, children }) => (
  <Arriving className="welcome">
    <Sunset />
    <Title>
      <Rising soft={3}>Seven villas on the East Coast Road</Rising>
    </Title>
    <div>{children}</div>
  </Arriving>
);

export function Villas({ of = list, prices, book, home }) {
  return (
    <div id="villas">
      {of.map((v, i) => (
        <House
          key={v.slug}
          villa={inOwnWords(v, home)}
          price={prices[v.slug]}
          side={i % 2 ? "right" : "left"}
          book={book}
        />
      ))}
    </div>
  );
}
