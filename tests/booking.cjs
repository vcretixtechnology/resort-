// Booking in a real browser: the whole path, and everything that can go wrong when guests compete for the same rooms.
const {
  SITE,
  API,
  run,
  button,
  title,
  body,
  fillSignIn,
  signIn,
  register,
  asUser,
  local,
  equal,
} = require("./lib.cjs");

(async () => {
  const { addDays, date, today } = await import("../app/lib/format.js");
  // SHIFT moves all stays, to run this again on a local stack that already holds bookings
  const day = (n) => addDays(today(), n + Number(process.env.SHIFT || 0));

  async function pickDay(p, iso) {
    const target = p
      .locator("dialog[open]")
      .getByRole("button", { name: date(iso), exact: true });
    for (let i = 0; i < 12 && !(await target.count()); i++)
      await button(p, "Next month").click();
    await target.click(); // waits until the free nights have loaded
  }
  /** After the dates, villas that also let rooms by the day ask: entire villa or couple room. */
  const option = (p, name) =>
    p.locator("dialog[open] button.choice", { hasText: name });
  async function dates(p, from, to, asked = false, login) {
    await title(p, "Check-in");
    await pickDay(p, from);
    await title(p, "Check-out");
    await pickDay(p, to);
    await button(p, "Continue").click();
    if (login) {
      await title(p, "Create account");
      await login();
    }
    if (asked) await option(p, "Entire villa").click();
    await title(p, "Guests");
    await button(p, "Continue").click();
    await title(p, "Accommodation");
  }
  async function openVilla(p, slug, from, to) {
    await p.goto(SITE + "/villas/" + slug);
    await button(p, "Book This Villa").first().click();
    await dates(p, from, to);
  }
  const room = (p, name) =>
    p.locator("dialog[open]").getByRole("checkbox", { name: new RegExp(name) });
  async function details(p, phone = "+91 98765 43210") {
    await title(p, "Guest details");
    await p.locator('dialog[open] input[name="phone"]').fill(phone);
    await p.locator("dialog[open] .total").waitFor(); // the price stands above the button
  }
  const toReview = async (p, slug, from, to, name = "Room 1") => {
    await openVilla(p, slug, from, to);
    await room(p, name).check();
    await button(p, "Continue").click();
    await details(p);
  };
  const reserve = (p) => button(p, "Submit");
  const mine = async (p) => (await asUser(p, "/api/bookings")).body;

  await run("booking", {
    "the booking bar asks for a villa and keeps the chosen one": async (
      visit,
    ) => {
      const p = await visit();
      const shows = (name) =>
        p.locator(".bar button", { hasText: name }).waitFor();
      await p.goto(SITE + "/");
      await shows("Choose a villa");
      for (const name of [/^Check-in/, "Check availability"]) {
        await button(p, name).click();
        await title(p, "Select villa");
        await button(p, "Close").click();
      }
      // From the list of the seven villas
      await p
        .locator("#chess-villa")
        .getByRole("button", { name: "Check dates" })
        .click();
      await title(p, "Check-in");
      await body(p, /Chess Villa/);
      await button(p, "Close").click();
      await shows("Chess Villa");
      await button(p, /^Villa/).click();
      await p.locator("dialog[open] .choice", { hasText: "Moon View" }).click();
      await p.waitForURL(/\/villas\/moon-view-resorts$/);
      await p.locator("h1", { hasText: "Moon View" }).waitFor();
      await shows("Moon View");
    },

    "every villa in the list leads to its own page": async (visit) => {
      // The local stack has not opened this house for booking
      const p = await visit({ quiet: [/404.*vnct-35/] });
      await p.goto(SITE + "/");
      const villas = p.locator("dialog[open] .choice");
      await button(p, /^Book Your Stay/)
        .first()
        .click();
      await title(p, "Select villa");
      const pages = await villas.evaluateAll((all) =>
        all.map((a) => [a.querySelector("span").firstChild.data, a.href]),
      );
      if (
        pages.length < 7 ||
        new Set(pages.map((x) => x[1])).size < pages.length
      )
        throw Error("The list is not complete: " + pages);
      for (const [name, url] of pages) {
        await p.goto(url);
        await p.locator(".bar button", { hasText: name }).waitFor();
        // The list is there to go on to another villa; the villa of this page only closes it
        await p.locator(".bar button", { hasText: name }).click();
        await villas.filter({ hasText: name }).click();
        await p.locator("dialog[open]").waitFor({ state: "detached" });
        if (p.url() !== url) throw Error(name + " left its own page");
        await button(p, "Book This Villa").first().click();
        await title(p, "Check-in");
      }
    },

    "everyone may look around and choose dates; then comes the sign-in": async (
      visit,
    ) => {
      const p = await visit({ quiet: [/status of 400/] });
      for (const page of ["", "villas", "gallery", "about", "contact"]) {
        await p.goto(SITE + "/" + page);
        await p.locator("main h1, main h2").first().waitFor();
        equal(await p.locator("dialog[open]").count(), 0, "nothing is asked");
        equal(
          await p
            .locator('main a[href="/admin"], footer a[href="/admin"]')
            .count(),
          0,
          "no way to the admin panel is shown",
        );
      }
      await p.goto(SITE + "/villas/vnct-28");
      await p.locator("#prices .costs li").first().waitFor();
      for (const name of [
        /^Check-in/,
        /^Check-out/,
        "Check availability",
        "Book This Villa",
      ]) {
        await button(p, name).first().click();
        await title(p, "Check-in");
        await button(p, "Close").click();
      }
      await button(p, "Book This Villa").first().click();
      await title(p, "Check-in");
      await pickDay(p, day(5));
      await title(p, "Check-out");
      await pickDay(p, day(7));
      await button(p, "Continue").click();
      await title(p, "Create account");
      const stay = `VNCT Villa 28, ${date(day(5))} to ${date(day(7))}.`;
      await p.getByText("Create your account to book " + stay).waitFor();
      await button(p, "Close").click();
      await button(p, "Check availability").click(); // the dates are kept
      await title(p, "Create account");
      await button(p, "I have an account").click();
      await title(p, "Sign in");
      await p.getByText("Sign in to book " + stay).waitFor();
      await fillSignIn(p, "guest@example.com", "wrong-password");
      await body(p, "No account has this email and password.");
      await fillSignIn(p, "guest@example.com");
      await title(p, "Accommodation"); // straight on to the two options
      await option(p, "Couple room").waitFor();
      await option(p, "Entire villa").waitFor();
      await button(p, "Close").click();
      await p.reload();
      await button(p, "Book This Villa").first().click();
      await dates(p, day(5), day(7), true); // and still signed in
    },

    "visitor books, registers on the way, pays an advance, then the balance, and is sent to the owner to cancel":
      async (visit) => {
        const p = await visit();
        await p.goto(SITE + "/villas/white-villa");
        await button(p, "Book This Villa").first().click();
        await dates(p, day(20), day(22), false, async () => {
          const field = (name) =>
            p.locator(`dialog[open] input[name="${name}"]`);
          await field("fullName").fill("Meera Kumar");
          await field("email").fill(`first.${Date.now()}@example.com`);
          await field("password").fill("password123");
          await button(p, "Create account").click();
        });
        await p
          .locator("dialog[open]")
          .getByRole("radio", { name: /Entire villa/ })
          .check();
        await p.locator("dialog[open] .total").waitFor();
        await p.getByText("Add extras").click();
        await button(p, /Add Breakfast/).click();
        await body(p, /Breakfast/);
        await button(p, "Continue").click();
        await title(p, "Guest details");
        await p.locator('dialog[open] input[name="phone"]').waitFor();
        equal(
          await p.locator('dialog[open] input[name="fullName"]').inputValue(),
          "Meera Kumar",
          "name is filled in",
        );
        equal(
          await p.locator('dialog[open] input[name="email"]').count(),
          0,
          "the email is known from the sign-in and not asked again",
        );
        // Bad phone numbers stay in the form
        await p.locator('dialog[open] input[name="phone"]').fill("abc");
        await reserve(p).click();
        equal(
          await p.locator('dialog[open] input[name="phone"]:invalid').count(),
          1,
          "phone is checked",
        );
        await details(p);
        await reserve(p).click();
        await title(p, "Payment");
        await p
          .getByRole("timer")
          .getByText(/1[45]:\d\d/)
          .waitFor();
        // Closing Razorpay brings the guest back with the rooms still reserved
        await button(p, /^Pay ₹/).click();
        await p.locator("#rzp-close").click();
        await title(p, "Payment");
        await body(p, "Payment was not completed. You can try again.");
        await p.getByRole("radio", { name: /Advance/ }).check();
        await button(p, /^Pay ₹/).click();
        await p.locator("#rzp-pay").click();
        await title(p, "Booking confirmed");
        const file = p.waitForEvent("download");
        await button(p, "Download voucher").click();
        if (!/\.pdf$/.test((await file).suggestedFilename()))
          throw new Error("voucher is not a PDF");
        await p.getByRole("link", { name: "View booking" }).click();
        const balance = p.locator(".row", { hasText: /^Balance/ });
        await balance.waitFor();
        let [b] = await mine(p);
        equal(
          [b.status, b.paid * 4 === b.total],
          ["CONFIRMED", true],
          "advance of 25%",
        );
        await button(p, /^Pay ₹/).click();
        await p.locator("#rzp-pay").click();
        await balance.waitFor({ state: "detached" });
        [b] = await mine(p);
        equal([b.balance, b.paid], [0, b.total], "paid in full");
        await button(p, "Cancel booking").click();
        await title(p, "Cancel booking");
        await body(p, /contact the owner by phone or WhatsApp/);
        await body(p, /Cancelled bookings are not refunded/);
        await body(p, new RegExp(b.reference));
        const owner = p.locator("dialog[open]");
        equal(
          [
            await owner.locator('a[href^="tel:"]').count(),
            await owner.locator('a[href*="wa.me"]').count(),
            await owner.locator("form").count(),
          ],
          [2, 2, 0],
          "both numbers of the owner, and nothing to send",
        );
        [b] = await mine(p);
        equal(b.status, "CONFIRMED", "only the owner cancels a paid booking");
      },

    "two guests press Reserve for the same room at the same moment: one gets it":
      async (visit) => {
        const [x, y] = [await visit(), await visit()];
        await Promise.all([register(x, "Racer One"), register(y, "Racer Two")]);
        await Promise.all(
          [x, y].map((p) => toReview(p, "anu-garden", day(20), day(22))),
        );
        await Promise.all([x, y].map((p) => reserve(p).click()));
        const heading = (p) =>
          p
            .locator("dialog[open] h2", { hasText: /Payment|Accommodation/ })
            .innerText();
        const seen = await Promise.all([x, y].map(heading));
        equal(
          [...seen].sort(),
          ["Accommodation", "Payment"],
          "one wins, one loses",
        );
        const loser = seen[0] === "Payment" ? y : x;
        await body(
          loser,
          "Someone has just booked this. The choices below show what is still free.",
        );
        await room(loser, "Room 1").and(loser.locator(":disabled")).waitFor();
        // The loser can go straight on with a room that is still free
        await room(loser, "Room 2").check();
        await button(loser, "Continue").click();
        await reserve(loser).click();
        await title(loser, "Payment");
        const held = [...(await mine(x)), ...(await mine(y))].filter(
          (b) => b.status === "HELD",
        );
        equal(held.length, 2, "one booking each");
      },

    "entire villa against a single room at the same moment: one gets it":
      async (visit) => {
        const [x, y] = [await visit(), await visit()];
        await Promise.all([
          register(x, "Whole Villa"),
          register(y, "Single Room"),
        ]);
        await Promise.all([
          (async () => {
            await openVilla(x, "anu-garden", day(40), day(42));
            await x
              .locator("dialog[open]")
              .getByRole("radio", { name: /Entire villa/ })
              .check();
            await button(x, "Continue").click();
            await details(x);
          })(),
          toReview(y, "anu-garden", day(41), day(43), "Room 3"),
        ]);
        await Promise.all([x, y].map((p) => reserve(p).click()));
        const seen = await Promise.all(
          [x, y].map((p) =>
            p
              .locator("dialog[open] h2", { hasText: /Payment|Accommodation/ })
              .innerText(),
          ),
        );
        equal(
          [...seen].sort(),
          ["Accommodation", "Payment"],
          "one wins, one loses",
        );
        equal(
          [...(await mine(x)), ...(await mine(y))].length,
          1,
          "one booking in total",
        );
      },

    "ten clicks and a lost answer still make one booking": async (visit) => {
      const p = await visit({ quiet: [/ERR_FAILED/, /ERR_INTERNET/] });
      await register(p, "Quick Clicker");
      await toReview(p, "chess-villa", day(20), day(21));
      // The backend saves the booking, but its answer never reaches the browser
      let lost = 0;
      await p.route(API + "/api/bookings", async (r) => {
        if (r.request().method() !== "POST" || lost++) return r.fallback();
        await r.fetch();
        await r.abort();
      });
      await reserve(p).evaluate((b) => {
        for (let i = 0; i < 10; i++) b.click();
      });
      await p.locator('dialog[open] .notice[role="alert"]').waitFor();
      equal((await mine(p)).length, 1, "bookings after the lost answer");
      await reserve(p).evaluate((b) => {
        for (let i = 0; i < 10; i++) b.click();
      });
      await title(p, "Payment");
      equal((await mine(p)).length, 1, "bookings after trying again");
      // Ten clicks on Pay open one window with one order
      await button(p, /^Pay ₹/).evaluate((b) => {
        for (let i = 0; i < 10; i++) b.click();
      });
      await p.locator("#rzp-pay").click();
      await title(p, "Booking confirmed");
      equal(await p.evaluate(() => window.opened), 1, "payment windows");
    },

    "the same guest in two tabs lands on the one reservation": async (
      visit,
    ) => {
      const p = await visit();
      await register(p, "Two Tabs");
      const q = await p.context().newPage();
      q.setDefaultTimeout(12000);
      await Promise.all(
        [p, q].map((t) => toReview(t, "chess-villa", day(24), day(25))),
      );
      await Promise.all([p, q].map((t) => reserve(t).click()));
      await Promise.all([title(p, "Payment"), title(q, "Payment")]);
      equal((await mine(p)).length, 1, "bookings");
      // Paying in one tab: the other must not take the money a second time
      await button(p, /^Pay ₹/).click();
      await p.locator("#rzp-pay").click();
      await title(p, "Booking confirmed");
      await button(q, /^Pay ₹/).click();
      await title(q, "Booking confirmed");
      const [b] = await mine(p);
      equal(b.paid, b.total, "paid once");
    },

    "a reservation that runs out frees the room and says so": async (visit) => {
      const p = await visit(),
        q = await visit();
      await Promise.all([register(p, "Slow Payer"), register(q, "Next One")]);
      await toReview(p, "sky-heaven", day(20), day(21));
      await reserve(p).click();
      await title(p, "Payment");
      const [b] = await mine(p);
      // Meanwhile nobody else can choose the room
      await openVilla(q, "sky-heaven", day(20), day(21));
      await room(q, "Room 1").and(q.locator(":disabled")).waitFor();
      await local("expire", { booking: b.id, seconds: 4 });
      // The page learns the new end time when it asks for the booking again
      await button(p, /^Pay ₹/).click();
      await p.locator("#rzp-close").click();
      // The backend frees rooms every 30 seconds: at that very moment the last message comes at once
      await p
        .getByText(
          /The reservation time (has run out. Checking|ran out before payment)/,
        )
        .waitFor();
      equal(
        await button(p, /^Pay ₹/)
          .and(p.locator(":enabled"))
          .count(),
        0,
        "Pay is off",
      );
      await p
        .locator("dialog[open]")
        .getByText(/The reservation time ran out before payment/)
        .waitFor({ timeout: 45000 });
      await room(p, "Room 1").and(p.locator(":enabled")).waitFor();
      equal((await mine(p)).length, 0, "the list of stays leaves it out");
      equal(
        (await asUser(p, "/api/bookings/" + b.id)).body.status,
        "EXPIRED",
        "status",
      );
    },

    "a changed price is shown before anything is reserved": async (visit) => {
      const p = await visit(),
        admin = await visit();
      await admin.goto(SITE + "/account");
      await fillSignIn(admin, "owner@example.com");
      await button(admin, "Sign out").waitFor();
      await register(p, "Price Watcher");
      await toReview(p, "sky-heaven", day(30), day(31), "Room 2");
      const total = () => p.locator("dialog[open] .total span").innerText();
      const before = await total();
      const villas = (await asUser(admin, "/api/admin/properties")).body;
      const villa = (
        await asUser(
          admin,
          "/api/admin/properties/" +
            villas.find((v) => v.slug === "sky-heaven").id,
        )
      ).body;
      const two = villa.rooms.find((r) => r.name === "Room 2"),
        price = Math.max(two.weekdayPrice, two.weekendPrice) + 100000;
      equal(
        (
          await asUser(admin, `/api/admin/rooms/${two.id}/prices`, "PUT", {
            weekdayPrice: price,
            weekendPrice: price,
          })
        ).status,
        200,
        "price saved",
      );
      await reserve(p).click();
      await p.locator('dialog[open] .notice[role="alert"]').waitFor();
      equal((await mine(p)).length, 0, "nothing reserved at the old price");
      await p.waitForFunction(
        (x) =>
          document.querySelector("dialog[open] .total span")?.textContent !== x,
        before,
      );
      await reserve(p).click();
      await title(p, "Payment");
      equal(
        (await mine(p))[0].total,
        Math.round(price * 1.12),
        "new price with 12% tax",
      );
      await button(p, "Release and change").click();
      await title(p, "Accommodation");
      equal((await mine(p))[0].status, "CANCELLED", "released");
    },

    "a villa that is not open yet takes a request instead": async (visit) => {
      const p = await visit({ quiet: [/404.*vnct-35/] });
      const email = await register(p, "Ravi");
      await p.goto(SITE + "/villas/vnct-35");
      await button(p, "Book This Villa").first().click();
      await title(p, "Check-in");
      await pickDay(p, day(10));
      await pickDay(p, day(12));
      await button(p, "Continue").click();
      await button(p, "Continue").click();
      await title(p, "Guest details");
      await p.locator('input[name="phone"]').fill("9876543210");
      await button(p, "Submit").click();
      await title(p, "Request sent");
      await body(p, "We will reply to " + email); // not asked for again
    },

    "a request is followed until it is a booking, and the owner deletes both":
      async (visit) => {
        const p = await visit(),
          admin = await visit();
        await p.route(API + "/api/public/config", async (r) => {
          const answer = await r.fetch();
          await r.fulfill({
            response: answer,
            json: { ...(await answer.json()), onlinePayments: false },
          });
        });
        // A request belongs to an account, so that the guest finds it and the answer again
        await register(p, "Ravi");
        await openVilla(p, "moon-view-resorts", day(20), day(21));
        await room(p, "Room 1").check();
        await button(p, "Continue").click();
        await details(p);
        await body(p, /Online booking is not switched on yet/);
        await button(p, "Submit").click();
        await title(p, "Request sent");
        await p.locator("dialog[open]").getByText("Track your booking").click();
        await p.waitForURL(/account$/);
        const stay = p.locator(".stay", { hasText: "Moon View Resorts" });
        await stay.getByText("Waiting for our answer").waitFor();
        const mail = (await asUser(p, "/api/me")).body.profile.email;

        // The desk finds the form filled in with what the guest asked for
        await signIn(admin, "owner@example.com", "/admin");
        await button(admin, "Enquiries").click();
        const letter = admin
          .locator("tr", { hasText: `Moon View Resorts, ${date(day(20))} to` })
          .filter({ hasText: "Ravi" });
        await letter.getByRole("button").first().click();
        await button(admin, "Make this booking").click();
        await admin.locator(".total").waitFor();
        equal(
          [
            await admin.locator('input[type="date"]').first().inputValue(),
            await admin.locator('input[type="date"]').nth(1).inputValue(),
            await admin.getByRole("checkbox", { name: "Room 1" }).isChecked(),
            await admin
              .getByRole("checkbox", { name: "Entire villa" })
              .isChecked(),
            await admin.locator('input[name="guestName"]').inputValue(),
            await admin.locator('input[name="guestEmail"]').inputValue(),
            await admin.locator('input[name="guestPhone"]').inputValue(),
          ],
          [day(20), day(21), true, false, "Ravi", mail, "+91 98765 43210"],
          "the form is filled in",
        );
        await button(admin, "Confirm booking").click();
        await admin
          .locator(".row", { hasText: /^Status/ })
          .getByText("Confirmed")
          .waitFor();
        await p.reload();
        await stay.getByText("Confirmed").waitFor();
        equal(
          await stay.count(),
          1,
          "the booking takes the place of the request",
        );

        await button(admin, "Delete booking").click();
        await admin.locator('input[name="q"]').waitFor(); // back in the list
        await button(admin, "Enquiries").click();
        await letter.getByRole("button", { name: "Delete" }).click();
        await letter.waitFor({ state: "detached" });
        await p.reload();
        await p.getByText(/You have no booking yet/).waitFor();
        equal((await asUser(p, "/api/enquiries")).body.length, 0, "all gone");
      },

    "every night has its own price and its own number of guests": async (
      visit,
    ) => {
      const p = await visit();
      await register(p, "Night Counter");
      await p.goto(SITE + "/villas/vnct-28");
      const lines = p.locator("#prices .costs").first().locator("li");
      await lines.first().waitFor();
      equal(
        (await lines.allInnerTexts()).map((x) => x.replace(/\s+/g, " ")),
        [
          "Monday to Thursday ₹8,000",
          "Friday ₹9,000",
          "Saturday 15 guests included ₹10,000",
          "Sunday ₹8,000",
        ],
        "price list",
      );
      const { weekday } = await import("../app/lib/format.js");
      let friday = day(60);
      while (weekday(friday) !== 5) friday = addDays(friday, 1);
      await button(p, "Book This Villa").first().click();
      await dates(p, friday, addDays(friday, 2), true); // Friday and Saturday night
      await body(p, /10 guests included · ₹9,000 to ₹10,000 a night/);
      equal(
        (await p.locator("dialog[open] .total span").innerText()).trim(),
        "₹19,000",
        "both nights",
      );
      const most = async (from, to) => {
        await button(p, "Change dates").click();
        await title(p, "Check-in");
        await pickDay(p, from);
        await title(p, "Check-out");
        await pickDay(p, to);
        await button(p, "Continue").click();
        await option(p, "Entire villa").click();
        await title(p, "Guests");
        for (let i = 0; i < 20; i++) {
          const more = button(p, "Add Adults");
          if (await more.isDisabled()) break;
          await more.click();
        }
        const n = await p
          .locator('dialog[open] output[aria-label="Adults"]')
          .innerText();
        await button(p, "Continue").click();
        await title(p, "Accommodation");
        return Number(n);
      };
      // Twenty may come: fifteen are included on Saturday night and ten on Friday night, each one more costs ₹500
      const costs = async (line, total) => {
        await body(p, line);
        equal(
          (await p.locator("dialog[open] .total span").innerText()).trim(),
          total,
          "with extra guests",
        );
      };
      equal(
        await most(addDays(friday, 1), addDays(friday, 2)),
        20,
        "Saturday night",
      );
      await costs(/5 extra guests x 1 night\s*₹2,500/, "₹12,500");
      equal(await most(friday, addDays(friday, 1)), 20, "Friday night");
      await costs(/10 extra guests x 1 night\s*₹5,000/, "₹14,000");
      // One guest pays the price of the villa as well
      await button(p, "Edit guests").click();
      await title(p, "Guests");
      await body(p, /10 extra guests, 1 night\s*₹5,000/);
      equal(
        await p.locator("dialog[open] p").count(),
        0,
        "the numbers and the price, no text",
      );
      for (let i = 0; i < 19; i++) await button(p, "Remove Adults").click();
      equal(await button(p, "Remove Adults").isDisabled(), true, "one guest");
      await button(p, "Continue").click();
      await costs(/Entire property x 1 night\(s\)\s*₹9,000/, "₹9,000");
    },

    "after the dates: entire villa or couple room, and what is taken": async (
      visit,
    ) => {
      const p = await visit(),
        q = await visit(),
        owner = await visit();
      await signIn(owner, "owner@example.com");
      const { id } = await (
        await fetch(API + "/api/public/properties/vnct-28")
      ).json();
      await asUser(owner, `/api/admin/properties/${id}/blocks`, "POST", {
        roomIds: [],
        startDate: day(52),
        endDate: day(54),
        reason: "Painting",
      });
      const couple = async (x, until, name) => {
        await pickDay(x, day(47));
        await title(x, "Check-out");
        await pickDay(x, day(until));
        await button(x, "Continue").click();
        await title(x, "Accommodation");
        await option(x, "₹1,500 a room for 2 guests").waitFor();
        await option(x, `${date(day(47))}, 6:00 am to 10:00 pm`).click();
        await room(x, name).check();
        await x.locator("dialog[open] .total").waitFor();
      };
      await Promise.all([register(p, "Couple One"), register(q, "Couple Two")]);
      await p.goto(SITE + "/villas/vnct-28");
      await button(p, "Book This Villa").first().click();
      await title(p, "Check-in");
      await couple(p, 48, "Room 1");
      equal(
        (await p.locator("dialog[open] .total span").innerText()).trim(),
        "₹1,500",
        "price of the day",
      );
      // A room is for two; the third and the fourth guest cost ₹500 each, and a fifth needs another room
      const total = (rupees) =>
        p
          .locator("dialog[open] .total", { hasText: rupees })
          .getByText(rupees, { exact: true })
          .waitFor();
      await button(p, "Add Adults").click();
      await total("₹2,000");
      await button(p, "Add Children").click();
      await total("₹2,500");
      await body(p, /2 extra guests\s*₹1,000/);
      for (const more of ["Add Adults", "Add Children"])
        equal(await button(p, more).isDisabled(), true, "four in a room");
      await room(p, "Room 2").check();
      await total("₹3,000"); // four guests in two rooms are no extra guests
      await room(p, "Room 2").uncheck();
      await button(p, "Remove Children").click();
      await button(p, "Remove Adults").click();
      await button(p, "Remove Adults").click();
      await total("₹1,500"); // one guest pays the same price
      await button(p, "Add Adults").click();
      await total("₹1,500");
      // Every room shows its photos over the whole screen; closing them leads back to the choice
      await button(p, "View room: Room 2").click();
      const viewer = p.locator("dialog.viewer[open]");
      await viewer.getByText("Room 2", { exact: true }).waitFor();
      const shown = () => viewer.locator("img").getAttribute("src");
      const first = await shown();
      if (!/vnct\/7591-1600/.test(first)) throw Error("wrong photo: " + first);
      await button(p, "Next").click();
      if ((await shown()) === first) throw Error("the photo stays");
      await p.waitForFunction(
        () => document.querySelector("dialog.viewer img").naturalWidth > 0,
      );
      await p.keyboard.press("Escape");
      await viewer.waitFor({ state: "detached" });
      equal(await room(p, "Room 1").isChecked(), true, "the choice is kept");
      equal(
        await room(p, "Room 2").isChecked(),
        false,
        "looking is not taking",
      );
      // The guest may still change over to the entire villa and back
      await button(p, "Change stay").click();
      await option(p, "Entire villa")
        .getByText("a night for 10 guests, each extra guest ₹500")
        .waitFor();
      await option(p, "Entire villa").click();
      await title(p, "Guests");
      await button(p, "Continue").click();
      await body(p, /10 guests included/);
      await button(p, "Change stay").click();
      await option(p, "Couple room").click();
      await room(p, "Room 1").check();
      await p.locator("dialog[open] .total").waitFor();
      await button(p, "Continue").click();
      await details(p);
      await body(p, "You can pay ₹500 now and the rest later.");
      await reserve(p).click();
      await title(p, "Payment");
      const [b] = await mine(p);
      equal([b.mode, b.checkIn, b.checkOut], ["DAY", day(47), day(47)], "kept");
      await p.goto(SITE + "/account");
      await p.getByText(date(day(47)) + ", day visit").waitFor();

      // Now the entire villa is gone for that night, while other couples still find a room
      await q.goto(SITE + "/villas/vnct-28");
      await button(q, "Book This Villa").first().click();
      await title(q, "Check-in");
      const night = (n) =>
        q
          .locator("dialog[open]")
          .getByRole("button", { name: date(day(n)), exact: true });
      const go = q
        .locator("dialog[open]")
        .getByRole("button", { name: "Continue" });
      const says = (text) =>
        q.locator('dialog[open] [role="alert"]', { hasText: text });
      const villaGone = (n) =>
        says(
          `Oops! Not every room is free on ${date(day(n))}, so the entire villa cannot be booked. Try a couple room, a different date or a different villa.`,
        );
      await pickDay(q, day(47));
      await title(q, "Check-out");
      await villaGone(47).waitFor();
      await q.waitForFunction(() => {
        const box = document.querySelector("dialog[open]"),
          x = box.querySelector('[role="alert"]').getBoundingClientRect(),
          y = box.getBoundingClientRect();
        return x.top >= y.top && x.bottom <= y.bottom;
      });
      // A stay with a booked night in it; the visit starts early, so the night before is taken too
      await button(q, "Change check-in").click();
      await title(q, "Check-in");
      if (!(await night(44).count())) await button(q, "Previous month").click();
      await night(44).click();
      await title(q, "Check-out");
      equal(await says("Oops!").count(), 0, "a free night");
      await pickDay(q, day(49));
      await villaGone(46).waitFor();
      await go.click();
      await villaGone(46).waitFor();
      equal(await option(q, "Entire villa").isDisabled(), true, "no villa");
      equal(await option(q, "Couple room").isDisabled(), false, "a room");

      // Where nothing is left the guest cannot go on
      await button(q, "Change dates").click();
      await title(q, "Check-in");
      await pickDay(q, day(52));
      await says(
        `Oops! ${date(day(52))} is already booked. Try a different date or a different villa.`,
      ).waitFor();
      await title(q, "Check-in");
      equal(await go.isDisabled(), true, "nothing is free");
      await button(q, "See other villas").click();
      await title(q, "Select villa");
      await button(q, "Close").click();

      // The same day in and out is only for a couple
      await button(q, /^Check-in/).click();
      await title(q, "Check-in");
      await q.locator("dialog[open] .days button").first().waitFor();
      if (!(await night(47).count())) await button(q, "Previous month").click();
      await couple(q, 47, "Room 2");
      equal(await room(q, "Room 1").isDisabled(), true, "the taken room");
      await button(q, "Change stay").click();
      equal(await option(q, "Entire villa").isDisabled(), true, "no night");
    },

    "before online booking opens the guest reads the owner's numbers at once":
      async (visit) => {
        const p = await visit({ quiet: [/503/] });
        await p.route(API + "/api/**", (r) =>
          r.fulfill({
            status: 503,
            contentType: "application/problem+json",
            body: '{"status":503,"code":"NOT_OPEN","detail":"Online booking is not open yet."}',
          }),
        );
        await p.goto(SITE + "/villas/moon-view-resorts");
        await button(p, "Book This Villa").first().click();
        await body(p, /Online booking is not open yet/);
        equal(
          [
            await p.locator('dialog[open] a[href^="tel:"]').count(),
            await p.locator("dialog[open] .days").count(),
          ],
          [2, 0],
          "numbers instead of a calendar",
        );
      },

    "when the booking service cannot be reached the guest can try again":
      async (visit) => {
        const p = await visit({ quiet: [/ERR_FAILED/] });
        let down = true;
        await p.route(API + "/api/**", (r) =>
          down ? r.abort() : r.fallback(),
        );
        await p.goto(SITE + "/villas/moon-view-resorts");
        await button(p, "Book This Villa").first().click();
        await title(p, "Check-in");
        // No error and no dead end: dates can be chosen, and the rooms follow when the service is back
        await body(p, /We check whether they are free/);
        await dates(p, day(23), day(24), false, async () => {
          await button(p, "I have an account").click();
          await fillSignIn(p, "guest@example.com");
        });
        await p.locator('dialog[open] .notice[role="alert"]').waitFor();
        down = false;
        await room(p, "Room 1").waitFor({ timeout: 20000 });
      },
  });
})();
