import { createContext, useContext } from "react";
import { api } from "../lib/api";
import { signOut, useSession } from "../lib/auth";
import { Shell, SignInPage } from "./Account";
import { Enquiries, Guests, HomePage, Queries } from "./admin/Office";
import { AdminBookings } from "./admin/Bookings";
import { GalleryDesk } from "./admin/Gallery";
import { Availability } from "./admin/Availability";
import { Pricing, Villas } from "./admin/Villas";
import { Dashboard, Payments } from "./admin/Money";
import { Loaded, Loading, Notice, useAction, useHash, useLoad } from "./ui";

// Each page with the permission the backend asks for. Hiding a tab is a courtesy; the backend enforces it.
const pages = [
  ["dashboard", "Dashboard", "VIEW_FINANCE", Dashboard],
  ["bookings", "Bookings", "VIEW_BOOKINGS", AdminBookings],
  ["availability", "Availability", "VIEW_BOOKINGS", Availability],
  ["enquiries", "Enquiries", "MANAGE_BOOKINGS", Enquiries],
  ["queries", "Queries", "MANAGE_BOOKINGS", Queries],
  ["pricing", "Prices and times", "EDIT_PRICES", Pricing],
  ["gallery", "Gallery", "EDIT_PROPERTY", GalleryDesk],
  ["home", "Home page", "OWNER_ONLY", HomePage],
  ["villas", "Villas", "VIEW_BOOKINGS", Villas],
  ["payments", "Payments", "VIEW_FINANCE", Payments],
  ["guests", "Guests", "VIEW_BOOKINGS", Guests],
];

const Desk = createContext(null);
/** { can, villas, reloadVillas, go } */
export const useDesk = () => useContext(Desk);

export default function Admin() {
  const session = useSession(),
    [[tab, id], go] = useHash(),
    leaving = useAction();
  const staff = session.profile && session.profile.role !== "CUSTOMER";
  const villas = useLoad(
    (signal) => (staff ? api("/api/admin/properties", { signal }) : undefined),
    [staff],
  );
  const kind = "Administration";
  if (session.loading || (session.user && !session.profile))
    return (
      <Shell kind={kind} title="Admin panel" menu={[]}>
        {session.error ? <Notice error={session.error} /> : <Loading />}
      </Shell>
    );
  if (!session.profile) return <SignInPage kind={kind} />;
  const leave = () => leaving.run(signOut);
  if (!staff)
    return (
      <Shell
        kind={kind}
        title="Staff only"
        menu={[["sign-out", "Sign out"]]}
        go={leave}
      >
        <p>
          You are signed in as {session.profile.email}, which is a guest
          account. The admin panel is for the owner.
        </p>
        <a className="line" href="/account">
          My account
        </a>
      </Shell>
    );
  const can = (permission) => session.permissions.includes(permission);
  const allowed = pages.filter(([, , permission]) => can(permission));
  const page = allowed.find(([x]) => x === tab) || (tab ? null : allowed[0]);
  const Page = page?.[3];
  return (
    <Shell
      kind={kind}
      title={page?.[1] || "Not available"}
      current={page?.[0]}
      menu={[
        ...allowed.map(([x, name]) => [x, name]),
        ["sign-out", "Sign out"],
      ]}
      go={(to) => (to === "sign-out" ? leave() : go(to))}
    >
      <Notice error={leaving.error} />
      {!page ? (
        <p>This page does not exist, or your role does not include it.</p>
      ) : (
        <Loaded from={villas}>
          {(rows) => (
            <Desk.Provider
              value={{
                can,
                villas: rows,
                reloadVillas: villas.reload,
                go,
              }}
            >
              <Page key={page[0]} id={id} open={(x) => go(page[0], x)} />
            </Desk.Provider>
          )}
        </Loaded>
      )}
    </Shell>
  );
}

export function VillaSelect({ value, change, all = "All properties" }) {
  const { villas } = useDesk();
  return (
    <select
      aria-label="Property"
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      {all && <option value="">{all}</option>}
      {villas
        .filter((v) => v.status !== "ARCHIVED" || v.id === value)
        .map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
    </select>
  );
}

export function Period({ from, to, change, children }) {
  return (
    <form
      className="filterBar"
      onSubmit={(e) => {
        e.preventDefault();
        change(e.currentTarget.from.value, e.currentTarget.to.value);
      }}
    >
      <label>
        From
        <input type="date" name="from" required defaultValue={from} />
      </label>
      <label>
        To
        <input type="date" name="to" required defaultValue={to} />
      </label>
      {children}
      <button className="primary">Show</button>
    </form>
  );
}
