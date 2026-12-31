import { useState } from "react";
import { Video } from "lucide-react";
import { clip } from "../../data";
import { api } from "../../lib/api";
import { plural } from "../../lib/format";
import {
  addedToGallery,
  filmName,
  picture,
  places,
  still,
  wholeGallery,
} from "../../lib/gallery";
import { accepted, addToGallery, deleteFromGallery } from "../../lib/upload";
import { siteVilla } from "../../lib/villas";
import { useDesk, VillaSelect } from "../Admin";
import {
  Form,
  Loaded,
  Loading,
  Modal,
  Notice,
  useAction,
  useLoad,
} from "../ui";

const kinds = [
  ["", "Photos and videos", (x) => !x.hidden],
  ["photos", "Photos", (x) => !x.hidden && !x.film],
  ["videos", "Videos", (x) => !x.hidden && x.film],
  ["added", "Added by you", (x) => x.own],
  ["removed", "Removed", (x) => x.hidden],
];
const page = 48;

/** All photos and videos of the Gallery page: add new ones, take any of them out, put built-in ones back. */
export function GalleryDesk() {
  const { can, villas } = useDesk(),
    data = useLoad((signal) => addedToGallery(signal), []),
    act = useAction(),
    [villaId, setVilla] = useState(""),
    [kind, setKind] = useState(""),
    [shown, show] = useState(page),
    [seen, look] = useState(null),
    [progress, tell] = useState("");
  const slug = villas.find((v) => v.id === villaId)?.slug;
  const nameOf = (s) =>
    villas.find((v) => v.slug === s)?.name || siteVilla(s)?.name || s;
  const may = (x) =>
    x.own ? villas.some((v) => v.slug === x.villas[0]) : can("OWNER_ONLY");

  const upload = async (values, form) => {
    const files = [...form.file.files];
    let done = 0;
    try {
      for (const file of files) {
        tell(`Uploading ${done + 1} of ${files.length}`);
        await addToGallery(values.villaId, file, values);
        done++;
      }
    } catch (error) {
      throw new Error((done ? `${done} added. ` : "") + error.message);
    } finally {
      tell("");
      if (done) data.reload();
    }
    form.reset();
    return plural(done, "file") + " added. Guests see it on the Gallery page.";
  };
  const remove = (x) => {
    if (x.own && !confirm(`Delete “${x.name}” for good?`)) return;
    act.run(async () => {
      if (x.own) await deleteFromGallery(x.id);
      else
        await api("/api/admin/gallery/built-in", {
          method: "PUT",
          body: { id: x.id, hidden: !x.hidden },
        });
      data.reload();
    });
  };

  return (
    <>
      <h3>Add photos or videos</h3>
      <Form
        fields={[
          {
            name: "file",
            label: "Choose files",
            type: "file",
            accept: accepted,
            multiple: true,
            required: true,
            wide: true,
            hint: "Photos (JPG, PNG, WebP) up to any size, videos (MP4) up to 50 MB",
          },
          {
            name: "villaId",
            label: "Villa",
            type: "select",
            options: villas
              .filter((v) => v.status !== "ARCHIVED")
              .map((v) => [v.id, v.name]),
          },
          {
            name: "place",
            label: "Shown under",
            type: "select",
            options: places,
          },
          {
            name: "name",
            label: "Name",
            required: true,
            max: 200,
            wide: true,
            placeholder: "Pool at night",
          },
        ]}
        submit="Add to gallery"
        onSubmit={upload}
      />
      {progress && <Loading>{progress}</Loading>}
      <h3>In the gallery</h3>
      <div className="filterBar">
        <VillaSelect
          value={villaId}
          change={(id) => {
            setVilla(id);
            show(page);
          }}
        />
        <select
          aria-label="Kind"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            show(page);
          }}
        >
          {kinds.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Notice error={act.error} />
      <Loaded from={data}>
        {(answer) => {
          const found = wholeGallery(answer).filter(
            (x) =>
              kinds.find(([key]) => key === kind)[2](x) &&
              (!slug || x.villas.includes(slug)),
          );
          return (
            <>
              <p role="status">{plural(found.length, "file")}</p>
              <div className="pictures">
                {found.slice(0, shown).map((x) => (
                  <figure key={x.id} className={x.hidden ? "off" : undefined}>
                    <button
                      aria-label={"Look at " + x.name}
                      onClick={() => look(x)}
                    >
                      <img src={still(x)} alt="" loading="lazy" />
                      {x.film && <Video aria-hidden="true" />}
                    </button>
                    <figcaption>
                      {x.name}
                      <small>{x.villas.map(nameOf).join(" and ")}</small>
                    </figcaption>
                    {may(x) && (
                      <button
                        className="line"
                        disabled={act.busy}
                        onClick={() => remove(x)}
                      >
                        {x.own ? "Delete" : x.hidden ? "Put back" : "Remove"}
                      </button>
                    )}
                  </figure>
                ))}
              </div>
              {shown < found.length && (
                <button className="primary" onClick={() => show(shown + page)}>
                  Show more
                </button>
              )}
            </>
          );
        }}
      </Loaded>
      {seen && (
        <Modal title={seen.name} close={() => look(null)}>
          {seen.film ? (
            <video
              src={seen.own?.url || clip(filmName(seen))}
              autoPlay
              muted
              loop
              playsInline
            />
          ) : (
            <img src={picture(seen, 1600)} alt={seen.name} />
          )}
        </Modal>
      )}
    </>
  );
}
