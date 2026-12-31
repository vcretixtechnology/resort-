import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { brand } from "../data";
import { rupees as money } from "../lib/format";

/** Runs one action at a time: a second click while the first is on its way is ignored. */
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    running = useRef(false);
  const run = useCallback(async (action) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (e) {
      setError(e);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

/** Loads data and ignores answers that arrive after a newer request. */
export function useLoad(load, deps) {
  const [state, set] = useState({ loading: true });
  const [turn, again] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    set((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve(load(stop.signal)).then(
      (data) => stop.signal.aborted || set({ data, loading: false }),
      (error) =>
        stop.signal.aborted || set((s) => ({ ...s, error, loading: false })),
    );
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, turn]);
  return { ...state, reload: useCallback(() => again((n) => n + 1), []) };
}

/** The part of the address after #, as ["bookings", "id"]. */
export function useHash() {
  const read = () => {
    const hash = location.hash.slice(1);
    // Links in sign-in emails also use the # part. Those belong to Supabase.
    return /access_token=|error=/.test(hash)
      ? []
      : hash.split("/").filter(Boolean);
  };
  const [parts, set] = useState([]);
  useEffect(() => {
    const update = () => set(read());
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return [parts, (...to) => (location.hash = to.filter(Boolean).join("/"))];
}

export function Notice({ error, children, good = false }) {
  const text = error?.message || children;
  if (!text) return null;
  return (
    <p
      className={"notice" + (good ? " good" : "")}
      role={good ? "status" : "alert"}
    >
      {text}
    </p>
  );
}
export const Loading = ({ children = "Loading" }) => (
  <p className="loading" role="status">
    {children}…
  </p>
);

/** Shows loading, failure or the data. */
export function Loaded({ from, children, empty }) {
  if (from.error)
    return (
      <>
        <Notice error={from.error} />
        <button className="line" onClick={from.reload}>
          Try again
        </button>
      </>
    );
  if (from.data === undefined || from.data === null) return <Loading />;
  if (empty && from.data.length === 0) return <p>{empty}</p>;
  return children(from.data);
}

export function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("h2")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div className="inside">
        <button
          className="close"
          type="button"
          aria-label="Close"
          onClick={close}
        >
          <X />
        </button>
        <h2 tabIndex={-1}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function Stepper({ label, value, change, min = 0, max = 50 }) {
  return (
    <div className="row stepper">
      {label}
      <span className="steps">
        <button
          type="button"
          aria-label={"Remove " + label}
          disabled={value <= min}
          onClick={() => change(value - 1)}
        >
          −
        </button>
        <output aria-label={label}>{value}</output>
        <button
          type="button"
          aria-label={"Add " + label}
          disabled={value >= max}
          onClick={() => change(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );
}

const toInput = (f, v) =>
  v === null || v === undefined
    ? ""
    : f.type === "money"
      ? v / 100
      : f.type === "list"
        ? v.join(", ")
        : f.type === "time"
          ? String(v).slice(0, 5)
          : v;
function fromInput(f, data) {
  if (f.type === "checkbox") return data.get(f.name) === "on";
  if (f.type === "checks")
    return data.getAll(f.name).map(f.number ? Number : String);
  const text = String(data.get(f.name) ?? "").trim();
  if (f.type === "list")
    return [
      ...new Set(
        text
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
  if (text === "") return f.empty === undefined ? null : f.empty;
  if (f.type === "money") return Math.round(Number(text) * 100);
  if (f.type === "number") return Number(text);
  return text;
}

/**
 * A form from a list of fields. The browser checks required, min, max and pattern; `check` covers rules
 * between fields; anything the backend refuses is shown next to its field.
 * Money is typed in rupees and sent in paise. An empty field is sent as null, or as `empty`.
 */
export function Form({
  fields,
  value = {},
  submit = "Save",
  ready = true,
  onSubmit,
  check,
  children,
  onChange,
}) {
  const { busy, error, run, setError } = useAction(),
    [saved, setSaved] = useState("");
  const problem = (name) =>
    Object.entries(error?.fields || {}).find(
      ([key]) => key.split(".").pop().replace(/\[.*$/, "") === name,
    )?.[1];
  const read = (form) => {
    const data = new FormData(form);
    return Object.fromEntries(
      fields.filter((f) => f.name).map((f) => [f.name, fromInput(f, data)]),
    );
  };
  return (
    <form
      className="form"
      onChange={(e) => {
        setSaved("");
        onChange?.(read(e.currentTarget));
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget,
          values = read(form),
          wrong = check?.(values);
        setSaved("");
        if (wrong) return setError(new Error(wrong));
        run(async () => {
          const message = await onSubmit(values, form);
          if (typeof message === "string") setSaved(message);
        });
      }}
    >
      <div className="fields">
        {fields.map((f, i) => {
          if (f.heading) return <h3 key={i}>{f.heading}</h3>;
          const v = f.name in value ? value[f.name] : f.default,
            wrong = problem(f.name),
            shared = {
              name: f.name,
              required: f.required,
              disabled: f.disabled,
              "aria-invalid": wrong ? true : undefined,
              "aria-describedby":
                wrong || f.hint ? f.name + "-hint" : undefined,
            };
          const hint = (wrong || f.hint) && (
            <span
              id={f.name + "-hint"}
              className={wrong ? "hint wrong" : "hint"}
            >
              {wrong || f.hint}
            </span>
          );
          if (f.type === "checkbox")
            return (
              <label key={f.name} className="check wide">
                <input type="checkbox" defaultChecked={!!v} {...shared} />
                <span>
                  {f.label}
                  {hint}
                </span>
              </label>
            );
          if (f.type === "checks")
            return (
              <fieldset key={f.name} className="wide checks">
                <legend>{f.label}</legend>
                {f.options.map(([id, text]) => (
                  <label key={id} className="check">
                    <input
                      type="checkbox"
                      name={f.name}
                      value={id}
                      defaultChecked={v?.some((x) => String(x) === String(id))}
                    />
                    <span>{text}</span>
                  </label>
                ))}
                {hint}
              </fieldset>
            );
          return (
            <label
              key={f.name}
              className={f.wide || f.type === "area" ? "wide" : ""}
            >
              {f.label}
              {f.type === "select" ? (
                <select defaultValue={v ?? ""} {...shared}>
                  {f.options.map(([id, text]) => (
                    <option key={id} value={id}>
                      {text}
                    </option>
                  ))}
                </select>
              ) : f.type === "area" ? (
                <textarea
                  rows={f.rows || 4}
                  maxLength={f.max}
                  defaultValue={toInput(f, v)}
                  {...shared}
                />
              ) : (
                <input
                  type={
                    { money: "number", list: "text" }[f.type] ||
                    f.type ||
                    "text"
                  }
                  inputMode={f.type === "money" ? "decimal" : undefined}
                  step={f.type === "money" ? "0.01" : f.step}
                  min={f.min ?? (f.type === "money" ? 0 : undefined)}
                  max={
                    ["number", "date", "money"].includes(f.type)
                      ? f.max
                      : undefined
                  }
                  maxLength={
                    ["number", "date", "money"].includes(f.type)
                      ? undefined
                      : f.max
                  }
                  minLength={f.minLength}
                  pattern={f.pattern}
                  title={f.title}
                  placeholder={f.placeholder}
                  accept={f.accept}
                  multiple={f.multiple}
                  autoComplete={f.autoComplete}
                  defaultValue={toInput(f, v)}
                  {...shared}
                />
              )}
              {hint}
            </label>
          );
        })}
      </div>
      <Notice error={error} />
      <Notice good>{saved}</Notice>
      <div className="formActions">
        {children}
        <button className="primary" disabled={busy || !ready}>
          {busy ? "Please wait…" : submit}
        </button>
      </div>
    </form>
  );
}

/** `columns`: [heading, (row) => cell]. `open` makes the first cell a button. */
export function Table({
  columns,
  rows,
  open,
  id = (r) => r.id,
  className = "",
}) {
  return (
    <div
      className={"table " + className}
      tabIndex={0}
      role="region"
      aria-label="Table, scrolls sideways"
    >
      <table>
        <thead>
          <tr>
            {columns.map(([name]) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={id(r) ?? i}>
              {columns.map(([name, cell], c) => (
                <td key={name} data-name={name}>
                  {c === 0 && open ? (
                    <button className="link" onClick={() => open(r)}>
                      {cell(r)}
                    </button>
                  ) : (
                    cell(r)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Facts = ({ rows }) =>
  rows
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(([name, value], i) => (
      <div className="row" key={i}>
        {name}
        <span>{value}</span>
      </div>
    ));

export function PriceLines({ quote, children }) {
  return (
    <div className="price">
      {quote.lines.map((l, i) => (
        <div className="row" key={i}>
          {l.label}
          <span>{money(l.amount)}</span>
        </div>
      ))}
      <div className="row total">
        Total
        <span>{money(quote.total)}</span>
      </div>
      {children}
    </div>
  );
}

// The owner's logo as a solid piece: its pictures (public/brand) stand one behind the other, --z logo heights deep
const layers = (name, ...depths) =>
  depths.map((z) => (
    <img
      key={name + z}
      src={`/brand/${name}.svg`}
      alt=""
      style={{ "--z": z }}
    />
  ));
export const Logo = () => (
  <a className="logo" href="/" aria-label={brand}>
    <span className="badge">
      {layers("side", -0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03)}
      {layers("sun", -0.036, 0.036)}
      {layers("sea", -0.046, 0.046)}
      {layers("palm", -0.056, 0.056)}
    </span>
    <span className="name">
      {layers("words-side", -0.018, -0.01, -0.002, 0.006)}
      {layers("words", 0.014)}
    </span>
  </a>
);
