import { CalendarDays, Heart, House } from "lucide-react";
import { list, photo } from "../data";
import { Clip } from "./Film";
import { Arriving, Backdrop, filmOf, Photo, Rising, Sign } from "./Villas";
import { ContactDetails } from "./Visit";

const villa = (slug) => list.find((v) => v.slug === slug);
const terrace = ["chess-villa/sunset", "Sunset from the terrace, Chess Villa"],
  owner = ["owner/mohamed-wasim"],
  garden = ["anu-garden/pool", "The pool at sunset, Anu Garden"];
/* Only what the houses show: no claims about the company that the owner has not given */
const offers = [
  "Pool access at every villa",
  "A rooftop pool at Sky Heaven",
  "A kitchen in every villa",
  "Garden and palms at Anu Garden",
];

/** The About us page: a film over the whole screen, the owner, then a film, two photos and three columns like a villa. */
export default function About({ contact }) {
  return (
    <>
      <div className="first own">
        <Backdrop villa={villa("anu-garden")} />
        <div className="headline">
          <h1>
            <Rising>About Us</Rising>
          </h1>
          <p>
            Seven villas in ECR, Kovalam and Nemmeli, and seven different ways
            to slow down along the coast.
          </p>
        </div>
      </div>
      {/* Told by the owner: his name, seven years, alone. Nothing else about him is known, so nothing else is said */}
      <Arriving className="house owner">
        <h2>
          <Rising>Mohamed Wasim</Rising>
        </h2>
        <img
          src={photo(owner, 1374)}
          srcSet={`${photo(owner, 800)} 800w, ${photo(owner, 1374)} 1374w`}
          sizes="(max-width: 900px) 92vw, 44vw"
          alt="Mohamed Wasim, owner of ECR Beach Stays"
        />
        <div className="words">
          <div>
            <h3>One man, seven years</h3>
            <p>
              Behind ECR Beach Stays there is no big team. There is one man. For
              seven years Mohamed Wasim has looked after it alone.
            </p>
            <p>
              Every villa, every booking and every guest is in his hands, on the
              busy weekends and on the quiet weekdays.
            </p>
            <p>
              It takes patience to keep going for seven years, and heart to do
              it on your own. When you stay with us, you are his guest.
            </p>
          </div>
          <div>
            <h3>The owner</h3>
            <ul>
              <li>
                <CalendarDays aria-hidden="true" />
                Seven years of welcoming guests
              </li>
              <li>
                <House aria-hidden="true" />
                Seven villas along the coast
              </li>
              <li>
                <Heart aria-hidden="true" />
                One man who cares for them all
              </li>
            </ul>
          </div>
          <div>
            <h3>Talk to us</h3>
            <ContactDetails saved={contact} />
          </div>
        </div>
      </Arriving>
      <Arriving className="house right">
        <h2>
          <Rising>The ECR Experience</Rising>
        </h2>
        <div className="front">
          <Clip of={filmOf(villa("sky-heaven"))} />
        </div>
        <figure className="one">
          <Photo of={garden} sizes="(max-width: 900px) 48vw, 26vw" />
          <figcaption>{garden[1]}</figcaption>
        </figure>
        <figure className="two">
          <Photo of={terrace} sizes="(max-width: 900px) 48vw, 26vw" />
          <figcaption>{terrace[1]}</figcaption>
        </figure>
        <div className="words">
          <div>
            <h3>Our villas</h3>
            <p>
              Spend the afternoon beside the garden pool at Anu Garden, or watch
              the sky change from the terrace at Chess Villa.
            </p>
          </div>
          <div>
            <h3>What you find</h3>
            <ul>
              {offers.map((x) => (
                <li key={x}>
                  <Sign of={x} />
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Your stay</h3>
            <p>
              Choose a villa and your dates. You see the price and the house
              rules before you book.
            </p>
            <div className="acts">
              <a className="solid" href="/villas">
                See All Villas
              </a>
              <a className="thread" href="/contact">
                Contact Us
              </a>
            </div>
          </div>
        </div>
      </Arriving>
    </>
  );
}
