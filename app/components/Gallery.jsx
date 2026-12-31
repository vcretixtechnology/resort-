import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ChevronLeft, ChevronRight, Video, X } from "lucide-react";
import { list } from "../data";
import {
  addedToGallery,
  filmName,
  picture,
  places,
  wholeGallery,
} from "../lib/gallery";
import { Clip } from "./Film";

const kinds = [
  ["all", "All", () => true],
  ["videos", "Videos", (x) => x.film],
  ...places.map(([k, name]) => [k, name, (x) => x.kinds.includes(k)]),
  ...list.map((v) => [v.slug, v.name, (x) => x.villas.includes(v.slug)]),
];
const villasOf = (x) => list.filter((v) => x.villas.includes(v.slug));
const house = (x) =>
  x.villas.length > 1
    ? "VNCT Villa 28 and Row Villa 35"
    : villasOf(x)[0]?.name || "ECR Beach Stays";
const several = (n, word) => n + " " + word + (n === 1 ? "" : "s");

// Three columns, two on phones and small tablets, none before the page knows its screen
const small = "(max-width: 900px)";
const useColumns = () =>
  useSyncExternalStore(
    (changed) => {
      const screen = matchMedia(small);
      screen.addEventListener("change", changed);
      return () => screen.removeEventListener("change", changed);
    },
    () => (matchMedia(small).matches ? 2 : 3),
    () => 0,
  );

/** The names of the rooms and villas in one row, which an arrow at its end moves on. */
function Choices({ chosen, choose }) {
  const row = useRef(null),
    [more, see] = useState({ left: false, right: true });
  const look = () => {
    const { scrollLeft: at, scrollWidth, clientWidth } = row.current;
    see({ left: at > 4, right: at < scrollWidth - clientWidth - 4 });
  };
  useEffect(() => {
    const watch = new ResizeObserver(look);
    watch.observe(row.current);
    return () => watch.disconnect();
  }, []);
  const move = (way) =>
    row.current.scrollBy({
      left: way * row.current.clientWidth * 0.7,
      behavior: "smooth",
    });
  return (
    <div className="choices">
      <button
        aria-label="Earlier names"
        disabled={!more.left}
        onClick={() => move(-1)}
      >
        <ChevronLeft />
      </button>
      <div ref={row} onScroll={look}>
        {kinds.map(([key, name]) => (
          <button
            key={key}
            aria-pressed={key === chosen}
            onClick={(e) => {
              choose(key);
              e.currentTarget.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
                inline: "center",
              });
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <button
        aria-label="More names"
        disabled={!more.right}
        onClick={() => move(1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

/** One photo or film over the whole screen, with the next and the one before at its sides. `text` replaces its name. */
function Viewer({ found, at, go, text }) {
  const ref = useRef(null),
    touch = useRef(0),
    x = found[at];
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const step = (way) => go((at + way + found.length) % found.length);
  const [villa] = villasOf(x);
  return (
    <dialog
      ref={ref}
      className="viewer"
      aria-label={x.name}
      onClose={() => go(-1)}
      onClick={(e) => {
        if (!e.target.closest("button, a, .big")) ref.current.close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") step(1);
        if (e.key === "ArrowLeft") step(-1);
      }}
      onTouchStart={(e) => {
        touch.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        const way = touch.current - e.changedTouches[0].clientX;
        if (Math.abs(way) > 50) step(Math.sign(way));
      }}
    >
      <button aria-label="Previous" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <figure>
        <div
          className="big"
          key={x.id}
          style={{
            "--shape": x.w / x.h,
            // The small picture is there at once and stays until the large one has come
            backgroundImage: x.film ? undefined : `url("${picture(x, 800)}")`,
          }}
        >
          {x.film ? (
            <Clip of={[filmName(x), x.name]} own={x.own} />
          ) : (
            <img src={picture(x, 1600)} alt={`${x.name}, ${house(x)}`} />
          )}
        </div>
        <figcaption>
          <strong>{text?.[0] || x.name}</strong>
          <span>
            {text?.[1] || house(x)}
            {!text && x.villas.length === 1 && (
              <a className="line" href={"/villas/" + villa.slug}>
                See this villa
              </a>
            )}
          </span>
        </figcaption>
      </figure>
      <button aria-label="Next" onClick={() => step(1)}>
        <ChevronRight />
      </button>
      <button
        className="close"
        aria-label="Close"
        onClick={() => ref.current.close()}
      >
        <X />
      </button>
    </dialog>
  );
}

/** The photos of one bedroom, for guests who choose a room. */
export function RoomView({ photos, text, close }) {
  const [at, go] = useState(0);
  const found = useMemo(() => {
    const all = wholeGallery();
    return photos.map((id) => all.find((x) => x.id === id));
  }, [photos]);
  return (
    <Viewer
      found={found}
      at={at}
      go={(n) => (n < 0 ? close() : go(n))}
      text={text}
    />
  );
}

const page = 24;

/** The built-in photos and films with the changes of the owner; without them if they do not come within a second. */
function useItems() {
  const [items, set] = useState();
  useEffect(() => {
    const stop = new AbortController(),
      late = setTimeout(() => set((was) => was || wholeGallery()), 1000);
    addedToGallery(stop.signal).then(
      (answer) => set(wholeGallery(answer).filter((x) => !x.hidden)),
      () => stop.signal.aborted || set((was) => was || wholeGallery()),
    );
    return () => {
      stop.abort();
      clearTimeout(late);
    };
  }, []);
  return items;
}

/** Every photo and film, sorted by room and by villa, in columns where each keeps its own shape. */
export default function Gallery() {
  const [chosen, choose] = useState("all"),
    [shown, show] = useState(page),
    [open, go] = useState(-1),
    columns = useColumns(),
    items = useItems(),
    end = useRef(null);
  const found = useMemo(
    () => (items || []).filter(kinds.find(([key]) => key === chosen)[2]),
    [chosen, items],
  );
  const films = found.filter((x) => x.film).length;
  // More of them as the end comes near
  useEffect(() => {
    if (!end.current) return;
    const watch = new IntersectionObserver(
      ([e]) => e.isIntersecting && show((n) => n + page),
      { rootMargin: "150% 0px" },
    );
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [shown, chosen, columns, items]);
  const sides = Array.from({ length: columns }, () => ({ tall: 0, all: [] }));
  if (columns)
    found.slice(0, shown).forEach((x, i) => {
      const side = sides.reduce((a, b) => (b.tall < a.tall ? b : a));
      side.all.push([x, i]);
      side.tall += x.h / x.w + 0.04;
    });
  return (
    <section className="gallery">
      <h1>Gallery</h1>
      <Choices
        chosen={chosen}
        choose={(key) => {
          choose(key);
          show(page);
        }}
      />
      <p role="status">
        {[
          found.length > films && several(found.length - films, "photo"),
          films > 0 && several(films, "video"),
        ]
          .filter(Boolean)
          .join(" and ")}
      </p>
      <div className="wall">
        {sides.map((side, n) => (
          <div key={n}>
            {side.all.map(([x, i]) => (
              <button
                key={x.id}
                style={{ aspectRatio: `${x.w} / ${x.h}` }}
                aria-label={`${x.name}, ${house(x)}`}
                onClick={() => go(i)}
              >
                {x.film ? (
                  <>
                    {/* Many run at once: phones get small ones */}
                    <Clip of={[filmName(x, columns < 3), x.name]} own={x.own} />
                    <Video aria-hidden="true" />
                  </>
                ) : (
                  <img
                    src={picture(x, 800)}
                    srcSet={`${picture(x, 800)} 800w, ${picture(x, 1600)} ${Math.min(1600, x.w)}w`}
                    sizes="(max-width: 900px) 47vw, 30vw"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                )}
                <span>
                  <strong>{x.name}</strong>
                  {house(x)}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
      {shown < found.length && <div ref={end} />}
      {open >= 0 && <Viewer found={found} at={open} go={go} />}
    </section>
  );
}
