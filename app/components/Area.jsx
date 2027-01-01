import { MapPin } from "lucide-react";
import { list } from "../data";
import { Backdrop, Photo, Rising, Villas } from "./Villas";

const villa = (slug) => list.find((v) => v.slug === slug);

/** The page of a place on ECR: a film with its name, three columns about it, its villas, questions and the other places. */
export default function Area({ of: area, prices, book, home }) {
  const villas = area.villas.map(villa);
  return (
    <div className="area">
      <div className="first own">
        <Backdrop villa={villa(area.film)} />
        <div className="headline">
          <h1>
            <Rising>{area.title}</Rising>
          </h1>
          <p>{area.lead}</p>
          <div className="acts">
            <button className="solid" onClick={() => book()}>
              Check dates and prices
            </button>
          </div>
        </div>
      </div>
      <section>
        <div className="words">
          {area.parts.map(([title, ...lines]) => (
            <div key={title}>
              <h2>{title}</h2>
              {lines.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          ))}
        </div>
      </section>
      {area.houses ? (
        <Villas of={villas} prices={prices} book={book} home={home} />
      ) : (
        <section>
          <h2>Villas to choose from</h2>
          <div className="others" style={{ "--many": villas.length }}>
            {villas.map((v) => (
              <a key={v.slug} href={"/villas/" + v.slug}>
                <Photo
                  of={v.photos[0]}
                  alt={`${v.name}, villa in ${v.place}, ECR Chennai`}
                  sizes="(max-width: 700px) 92vw, 30vw"
                />
                <span className="plate">
                  <span>
                    {v.name} <small>{v.place}</small>
                  </span>
                </span>
              </a>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2>Questions about {area.place}</h2>
        <div className="words asked">
          {area.questions.map(([question, answer]) => (
            <div key={question}>
              <h3>{question}</h3>
              <p>{answer}</p>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>More places on ECR</h2>
        <div className="more">
          {area.others.map((a) => (
            <a key={a.slug} className="place" href={"/" + a.slug}>
              <MapPin aria-hidden="true" />
              {a.title}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
