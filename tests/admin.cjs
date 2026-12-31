// The admin panel in a real browser: every section is opened and the daily work is done through its forms.
const {
  SITE,
  API,
  run,
  button,
  title,
  signIn,
  register,
  asUser,
  local,
  equal,
} = require("./lib.cjs");

(async () => {
  const { addDays, date, today } = await import("../app/lib/format.js");
  const day = (n) => addDays(today(), n + Number(process.env.SHIFT || 0));
  const box = (p) => p.locator("dialog[open]");
  const heading = (p, text) => p.locator("h1", { hasText: text }).waitFor();
  const closed = (p) => box(p).waitFor({ state: "detached" });
  const villaId = async (slug) =>
    (await (await fetch(API + "/api/public/properties/" + slug)).json()).id;
  async function owner(visit, page = "", o) {
    const p = await visit(o);
    await signIn(p, "owner@example.com");
    await p.goto(SITE + "/admin" + page);
    // While the page starts up, Next.js would undo a change of the part after #
    await p.locator("aside button").first().waitFor();
    return p;
  }
  async function newBooking(p, { villa, room, from, to, name }) {
    await p.goto(SITE + "/admin#bookings/new");
    // The dashboard it comes from has a Property box and dates as well
    await p.locator('input[name="guestName"]').waitFor();
    await p
      .locator('select[aria-label="Property"]')
      .selectOption({ label: villa });
    await p.locator('input[type="date"]').first().fill(from);
    await p.locator('input[type="date"]').nth(1).fill(to);
    await p.getByRole("checkbox", { name: "Entire villa" }).uncheck();
    await p.getByRole("checkbox", { name: room }).check();
    await p.locator(".total").waitFor();
    await p.locator('input[name="guestName"]').fill(name);
    await p.locator('input[name="guestPhone"]').fill("9876543210");
    await button(p, "Confirm booking").click();
    await p
      .locator(".row", { hasText: /^Status/ })
      .getByText("Confirmed")
      .waitFor();
  }

  await run("admin", {
    "every section opens for the owner, on a computer and on a phone": async (
      visit,
    ) => {
      for (const [width, height] of [
        [1280, 900],
        [375, 812],
      ]) {
        const p = await owner(visit, "", { width, height });
        await heading(p, "Dashboard");
        const names = await p.locator("aside button").allInnerTexts();
        equal(
          names,
          [
            "Dashboard",
            "Bookings",
            "Availability",
            "Enquiries",
            "Queries",
            "Prices and times",
            "Gallery",
            "Home page",
            "Villas",
            "Payments",
            "Guests",
            "Sign out",
          ],
          "sections",
        );
        for (const name of names.slice(0, -1)) {
          await button(p.locator("aside"), name).click();
          await heading(p, name);
          await p.waitForLoadState("networkidle");
          await p.locator(".loading").first().waitFor({ state: "detached" });
          equal(
            await p.locator('.notice[role="alert"]').allInnerTexts(),
            [],
            name + " shows no error",
          );
          const wide = await p.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          );
          if (wide > 0)
            throw new Error(`${name} is ${wide} px too wide at ${width}`);
          await p.screenshot({
            path: `test-results/admin-${width}-${name.toLowerCase().replace(/\W/g, "-")}.png`,
            fullPage: true,
          });
        }
      }
    },

    "the owner only ever sees the admin panel": async (visit) => {
      const p = await visit();
      await p.goto(SITE + "/admin");
      await p.locator('input[name="password"]').waitFor();
      equal(
        (await p.locator("main button").allInnerTexts()).join(", "),
        "Sign in, Sign in",
        "only the menu entry and the button to sign in",
      );
      await signIn(p, "owner@example.com");
      await heading(p, "Dashboard");
      await p.goto(SITE + "/account#messages");
      await p.waitForURL(/admin#enquiries$/);
      await heading(p, "Enquiries");
      equal(await button(p, "Booking history").count(), 0, "no guest pages");
    },

    "own prices for single nights, day visits, and a visit booked by phone":
      async (visit) => {
        const id = await villaId("vnct-28");
        const p = await owner(visit, "#pricing");
        await p.locator('select[aria-label="Property"]').selectOption(id);
        const seen = async () =>
          (await fetch(API + "/api/public/properties/vnct-28")).json();
        await p.waitForFunction(
          () => document.querySelector('input[name="dayPrice"]')?.value,
        );
        const value = (name) => p.locator(`input[name="${name}"]`).inputValue();
        equal(
          [
            await value("weekdayPrice"),
            await value("fridayPrice"),
            await value("saturdayPrice"),
            await value("sundayPrice"),
            await value("saturdayGuests"),
            await value("dayPrice"),
            await value("dayAdvance"),
          ],
          ["8000", "9000", "10000", "8000", "15", "1500", "500"],
          "what is saved is shown",
        );
        // Only what the owner needs, and nothing can be free by mistake
        equal(
          await p
            .locator("main form")
            .last()
            .locator("input")
            .evaluateAll((x) => x.map((i) => i.name).join(" ")),
          "weekdayPrice fridayPrice saturdayPrice sundayPrice saturdayGuests advancePercent dayPrice dayAdvance dayFrom dayUntil",
          "the fields",
        );
        const before = await seen();
        await p.locator('input[name="sundayPrice"]').fill("0");
        await button(p, "Save prices").click();
        equal(
          await p.locator('input[name="sundayPrice"]:invalid').count(),
          1,
          "a night for nothing",
        );
        await p.locator('input[name="sundayPrice"]').fill("8500");
        await p.locator('input[name="dayPrice"]').fill("1600");
        await p.locator('input[name="dayAdvance"]').fill("600");
        await button(p, "Save prices").click();
        await p.getByText("Saved", { exact: true }).waitFor();
        let now = await seen();
        equal(
          [
            now.dayPrice,
            now.dayAdvance,
            now.nightRates.map((r) => [r.night, r.price, r.guests]),
          ],
          [
            160000,
            60000,
            [
              [5, 900000, null],
              [6, null, 15],
              [7, 850000, null],
            ],
          ],
          "what guests see",
        );
        await p.locator('input[name="sundayPrice"]').fill("8000");
        await p.locator('input[name="dayPrice"]').fill("1500");
        await p.locator('input[name="dayAdvance"]').fill("500");
        await button(p, "Save prices").click();
        await p.getByText("Saved", { exact: true }).waitFor();
        now = await seen();
        equal(now, before, "back as it was, and nothing else has changed");

        await p.goto(SITE + "/admin#bookings/new");
        await p.locator('input[name="guestName"]').waitFor();
        await p.locator('select[aria-label="Property"]').selectOption(id);
        await p
          .getByRole("checkbox", { name: /Day visit, 6:00 am to 10:00 pm/ })
          .check();
        await p.getByRole("checkbox", { name: "Room 3" }).check();
        await p.locator('input[type="date"]').first().fill(day(75));
        await p.locator(".total", { hasText: "₹1,500" }).waitFor();
        await p.locator('input[name="guestName"]').fill("Phone Couple");
        await button(p, "Confirm booking").click();
        await p
          .getByText(date(day(75)) + ", day visit")
          .first()
          .waitFor();
      },

    "a new villa: details, prices, a room, then open for booking": async (
      visit,
    ) => {
      const p = await owner(visit, "#villas");
      await button(p, "Add villa").click();
      await p.locator('input[name="name"]').waitFor();
      equal(
        await p.locator('input[name="slug"]').inputValue(),
        "vnct-35",
        "the villa that is still missing is suggested",
      );
      const slug = "test-villa-" + Date.now(),
        name = "Test Villa " + slug.slice(-6);
      await p.locator('input[name="name"]').fill(name);
      await p.locator('input[name="slug"]').fill(slug);
      await p.locator('input[name="maxGuests"]').fill("4");
      await p.locator('input[name="baseGuests"]').fill("6");
      await p.locator('input[name="weekdayPrice"]').fill("10000.50");
      await p.locator('input[name="fridayPrice"]').fill("12000");
      await p.locator('input[name="saturdayPrice"]').fill("15000");
      await p.locator('input[name="sundayPrice"]').fill("10000.50");
      await button(p, "Add villa").click();
      await p
        .getByText("Included guests cannot be more than the most guests.")
        .waitFor();
      await p.locator('input[name="baseGuests"]').fill("4");
      await button(p, "Add villa").click();
      await p.locator("h2", { hasText: name }).waitFor();
      equal(
        await button(p, "Open for booking").isDisabled(),
        true,
        "cannot open without a room",
      );
      await button(p, "Add room").click();
      await box(p).locator('input[name="name"]').fill("Sea Room");
      await box(p).locator('input[name="capacity"]').fill("3");
      await box(p).locator('input[name="baseGuests"]').fill("2");
      await box(p).locator('input[name="weekdayPrice"]').fill("2500");
      await box(p).locator('input[name="weekendPrice"]').fill("3000");
      await box(p).getByRole("button", { name: "Add room" }).click();
      await closed(p);
      await button(p, "Open for booking").click();
      await p
        .getByText("Open: guests can book this villa on the website.")
        .waitFor();
      const v = await (
        await fetch(API + "/api/public/properties/" + slug)
      ).json();
      equal(
        [
          v.name,
          v.weekdayPrice,
          v.weekendPrice,
          v.weekendDays,
          v.nightRates,
          v.dayPrice,
          v.maxGuests,
          v.rooms.map((r) => r.name),
        ],
        [
          name,
          1000050,
          1500000,
          [6],
          [{ night: 5, price: 1200000, guests: null }],
          null,
          4,
          ["Sea Room"],
        ],
        "what guests see",
      );
      // From the list to the villa, and from there to its prices
      await button(p, "Villas").click();
      const line = p.locator("tr", { hasText: name }).last();
      await line.getByRole("button", { name: "Edit" }).click();
      await p.locator("h2", { hasText: name }).waitFor();
      const page = p.url();
      await button(p, "Edit prices").click();
      await p.waitForFunction(
        () =>
          document.querySelector('input[name="weekdayPrice"]')?.value ===
          "10000.5",
      );
      await p.goto(page);
      // Editing keeps everything else
      await p.locator('textarea[name="houseRules"]').fill("No smoking.");
      await button(p, "Save details").click();
      await p.getByText("Saved", { exact: true }).waitFor();
      const w = await (
        await fetch(API + "/api/public/properties/" + slug)
      ).json();
      equal(
        [w.houseRules, w.weekdayPrice, w.cancellationPolicy],
        ["No smoking.", 1000050, []],
        "after editing",
      );
      await button(p, "Edit").click();
      await box(p).locator('input[name="weekdayPrice"]').fill("2700");
      await button(p, "Save prices").click();
      await closed(p);
      await button(p, "Close for booking").click();
      await p.getByText("Closed: guests cannot book this villa yet.").waitFor();
      equal(
        (await fetch(API + "/api/public/properties/" + slug)).status,
        404,
        "closed for guests",
      );
    },

    "the price of special dates reaches the guest": async (visit) => {
      const p = await owner(visit, "#pricing");
      const chess = () =>
        p
          .locator('select[aria-label="Property"]')
          .selectOption({ label: "Chess Villa" });
      await chess();
      await p.locator('input[name="advancePercent"]').waitFor();
      await button(p, "Add special dates").click();
      await box(p).locator('input[name="name"]').fill("Festival");
      await box(p).locator('input[name="startDate"]').fill(day(200));
      await box(p).locator('input[name="endDate"]').fill(day(199));
      await box(p).locator('input[name="price"]').fill("30000");
      await button(p, "Save").last().click();
      await p.getByText("The last night is before the first night.").waitFor();
      await box(p).locator('input[name="endDate"]').fill(day(205));
      await button(p, "Save").last().click();
      await closed(p);
      const festival = p.locator(".row", { hasText: "Festival" });
      await festival.getByText("₹30,000 a night").waitFor();
      const v = await (
        await fetch(API + "/api/public/properties/chess-villa")
      ).json();
      const two = async (from) =>
        (
          await asUser(p, "/api/public/quote", "POST", {
            propertyId: v.id,
            mode: "WHOLE",
            roomIds: [],
            checkIn: day(from),
            checkOut: day(from + 2),
            adults: 2,
            children: 0,
            addons: [],
            couponCode: null,
            nonRefundable: false,
          })
        ).body.quote.lines[0].amount;
      equal(await two(201), 6000000, "two festival nights");
      if ((await two(207)) >= 6000000) throw Error("the festival goes on");
      await button(p, "Prices and times").click();
      await chess();
      await festival.getByRole("button", { name: "Remove" }).click();
      await festival.waitFor({ state: "detached" });
      if ((await two(201)) >= 6000000) throw Error("the festival is still on");
    },

    "walk-in guest: book, pay, check in, deposit, check out": async (visit) => {
      const p = await owner(visit);
      await newBooking(p, {
        villa: "Moon View Resorts",
        room: "Room 1",
        from: today(),
        to: day(2),
        name: "Walk In",
      });
      await button(p, "Record payment").click();
      await box(p).locator('input[name="amount"]').fill("1000");
      await box(p).locator('input[name="reference"]').fill("Cash box");
      await button(p, "Save").click();
      await closed(p);
      await p
        .locator(".row", { hasText: /^Paid/ })
        .getByText("₹1,000")
        .waitFor();
      // Money was received, so this one stays in the accounts
      await button(p, "Delete booking").click();
      await p.getByText(/so it stays in your accounts/).waitFor();
      await button(p, "Security deposit").click();
      await box(p).locator('input[name="collected"]').fill("2000");
      await box(p).locator('input[name="deducted"]').fill("500");
      await button(p, "Save").click();
      await p.getByText("Please give a reason for the deduction.").waitFor();
      await box(p).locator('input[name="reason"]').fill("Broken glass");
      await button(p, "Save").click();
      await closed(p);
      await button(p, "Check in").click();
      await p
        .locator(".row", { hasText: /^Status/ })
        .getByText("Checked in")
        .waitFor();
      const file = p.waitForEvent("download");
      await button(p, "Invoice").click();
      if (!/\.pdf$/.test((await file).suggestedFilename()))
        throw new Error("invoice is not a PDF");
      await button(p, "Check out").click();
      await p
        .locator(".row", { hasText: /^Status/ })
        .getByText("Stay completed")
        .waitFor();
      equal(await button(p, "Refund").count(), 0, "nothing about refunds");
      await button(p, "Payments").click();
      await p.locator("h3", { hasText: "Payments" }).waitFor();
      await button(p, "Add expense").click();
      await box(p).locator('input[name="amount"]').fill("750");
      await box(p).locator('input[name="note"]').fill("Pool cleaning");
      await button(p, "Save").click();
      await closed(p);
      await p
        .locator("tr", { hasText: "Pool cleaning" })
        .getByRole("button", { name: "Remove" })
        .click();
      await p
        .locator("tr", { hasText: "Pool cleaning" })
        .waitFor({ state: "detached" });
    },

    "phone booking is changed to other dates, then cancelled": async (
      visit,
    ) => {
      const p = await owner(visit);
      await newBooking(p, {
        villa: "Moon View Resorts",
        room: "Room 2",
        from: day(50),
        to: day(51),
        name: "Phone Guest",
      });
      await button(p, "Change booking").click();
      await box(p).locator(".total").waitFor();
      await box(p).locator('input[type="date"]').nth(1).fill(day(53));
      await box(p).locator('input[name="reason"]').fill("Two more nights");
      await p.waitForTimeout(900); // the new price
      await box(p).locator(".total").waitFor();
      await button(p, "Save change").click();
      await closed(p);
      await p
        .locator(".row", { hasText: /^Dates/ })
        .getByText(date(day(53)))
        .waitFor();
      // Money that has to go back stands under Payments; without any, nothing there is about refunds
      await button(p, "Record payment").click();
      await button(p, "Save").click();
      await closed(p);
      await p.locator("h3", { hasText: "Payments" }).waitFor();
      equal(
        (
          await asUser(
            p,
            `/api/admin/bookings/${p.url().split("/").pop()}/refunds`,
            "POST",
            { amount: 100000, reason: "Paid too late" },
          )
        ).status < 300,
        true,
        "refund asked for",
      );
      const booking = p.url();
      await button(p, "Payments").click();
      const row = p
        .locator("tr", { hasText: "Phone Guest" })
        .filter({ has: button(p, "Give back") });
      await row.getByRole("button", { name: "Give back" }).click();
      await box(p).locator('input[name="reference"]').fill("Cash returned");
      await button(p, "Give money back").click();
      await closed(p);
      await row.waitFor({ state: "detached" });
      await p.goto(booking);
      await button(p, "Cancel booking").click();
      await box(p).getByText("Cancelled bookings are not refunded.").waitFor();
      await box(p).locator('textarea[name="reason"]').fill("Guest called");
      await box(p)
        .locator("form")
        .getByRole("button", { name: "Cancel booking" })
        .click();
      await closed(p);
      await p
        .locator(".row", { hasText: /^Status/ })
        .getByText("Cancelled")
        .waitFor();
    },

    "closed dates disappear for guests until they are opened again": async (
      visit,
    ) => {
      const p = await owner(visit, "#availability");
      const id = await villaId("moon-view-resorts");
      const line = p
        .locator("table")
        .first()
        .locator("tr", { hasText: "Moon View Resorts" });
      await p.locator('input[aria-label="Day"]').fill(day(60));
      // Today a room may be taken by the walk-in guest of another test: wait for the rows of the new day
      await line.nth(1).waitFor({ state: "detached" });
      await line.getByText("Free").waitFor();
      await line.getByRole("button", { name: "Close" }).click();
      await box(p).locator('input[name="endDate"]').fill(day(62));
      await box(p).locator('input[name="reason"]').fill("Painting");
      await box(p).getByRole("button", { name: "Close dates" }).click();
      await closed(p);
      await line.getByText("Closed").waitFor();
      await line.getByText(date(day(62))).waitFor();
      const free = async () =>
        await (
          await fetch(
            `${API}/api/public/properties/${id}/availability?from=${day(60)}&to=${day(61)}`,
          )
        ).json();
      equal(
        JSON.stringify(await free()).includes('"wholeAvailable":true'),
        false,
        "closed for guests",
      );
      await line.getByRole("button", { name: "Open again" }).click();
      await p
        .locator(".row", { hasText: /Moon View Resorts.*Painting/ })
        .waitFor({ state: "detached" });
      equal(
        JSON.stringify(await free()).includes('"wholeAvailable":true'),
        true,
        "open again",
      );
    },

    "single rooms are closed and opened again": async (visit) => {
      const p = await owner(visit, "#availability");
      const id = await villaId("vnct-28");
      const lines = p
        .locator("table")
        .first()
        .locator("tr", { hasText: "VNCT Villa 28" });
      const line = (text) => lines.filter({ hasText: text });
      const guests = async () => {
        const [x] = await (
          await fetch(
            `${API}/api/public/properties/${id}/availability?from=${day(135)}&to=${day(135)}`,
          )
        ).json();
        return [x.wholeAvailable, x.freeRoomIds.length].join();
      };
      await p.locator('input[aria-label="Day"]').fill(day(135));
      await line("Free").getByRole("button", { name: "Close" }).click();
      const pick = (name) => box(p).getByRole("checkbox", { name });
      equal(await pick("Entire villa").isChecked(), true, "villa first");
      await pick("Room 2").check();
      equal(await pick("Entire villa").isChecked(), false, "only the room");
      await box(p).locator('input[name="reason"]').fill("New bed");
      await box(p).getByRole("button", { name: "Close dates" }).click();
      await closed(p);
      await line("Closed").getByText("Room 2", { exact: true }).waitFor();
      await line("Free").getByText("Room 1, Room 3").waitFor();
      equal(await guests(), "false,2", "one room closed for guests");

      await line("Free").getByRole("button", { name: "Close" }).click();
      equal(await pick("Entire villa").count(), 0, "a room is closed already");
      equal(await pick("Room 2").count(), 0, "only the rooms that are left");
      await box(p).getByRole("button", { name: "Close dates" }).click();
      await box(p).getByText("Choose the rooms to close.").waitFor();
      await pick("Room 1").check();
      await pick("Room 3").check();
      await box(p).getByRole("button", { name: "Close dates" }).click();
      await closed(p);
      await line("Free").waitFor({ state: "detached" });
      equal(await guests(), "false,0", "every room closed for guests");

      for (const rooms of ["Room 1, Room 3", "Room 2"]) {
        const row = line("Closed").filter({ hasText: rooms });
        await row.getByRole("button", { name: "Open again" }).click();
        await row.waitFor({ state: "detached" });
      }
      await line("Free").waitFor();
      equal(await lines.count(), 1, "one line again");
      equal(await guests(), "true,3", "open for guests again");

      await p
        .locator("table")
        .first()
        .locator("tr", { hasText: "White Villa" })
        .getByRole("button", { name: "Close" })
        .waitFor();
    },

    "a room closed on the villa's page is closed for the chosen dates only":
      async (visit) => {
        const id = await villaId("vnct-28");
        const [p, g] = [await owner(visit, "#villas/" + id), await visit()];
        const row = (text) => p.locator(".row", { hasText: text });
        await row("Room 2").getByRole("button", { name: "Edit" }).click();
        await box(p).getByRole("button", { name: "Close room" }).click();
        await box(p).getByRole("heading", { name: "Close Room 2" }).waitFor();
        await box(p).locator('input[name="startDate"]').fill(day(92));
        await box(p).locator('input[name="endDate"]').fill(day(93));
        await box(p).getByRole("button", { name: "Close dates" }).click();
        await closed(p);
        const shut = row("VNCT Villa 28, Room 2").filter({
          hasText: date(day(92)),
        });
        await shut.waitFor();
        const free = async () =>
          (
            await (
              await fetch(
                `${API}/api/public/properties/${id}/availability?from=${day(80)}&to=${day(110)}`,
              )
            ).json()
          )
            .filter((x) => !x.wholeAvailable)
            .map((x) => [x.date, x.freeRoomIds.length, x.dayRoomIds.length]);
        const others = (await free()).filter(([x]) => x !== day(92));
        equal(others, [], "every other date is free");
        equal(await free(), [[day(92), 2, 2]], "two rooms are left");

        // The guest sees one date with a dot, no crossed-out month, and only that room as taken
        await g.goto(SITE + "/villas/vnct-28");
        await button(g, "Book This Villa").first().click();
        const night = (n) =>
          box(g).getByRole("button", { name: date(day(n)), exact: true });
        const pick = async (n) => {
          await box(g).locator(".days button").first().waitFor();
          while (!(await night(n).count()))
            await button(g, "Next month").click();
          await night(n).click();
        };
        await box(g)
          .getByText(/On dates with a dot/)
          .waitFor();
        await pick(92);
        await box(g).getByRole("heading", { name: "Check-out" }).waitFor();
        await box(g).locator(".days .part").first().waitFor();
        equal(
          await box(g)
            .locator(".days .part")
            .evaluateAll((x) => x.map((b) => b.ariaLabel)),
          [date(day(92))],
          "one dot",
        );
        equal(await box(g).locator(".days .taken").count(), 0, "none crossed");
        await pick(93);
        await box(g)
          .getByText(`Oops! Not every room is free on ${date(day(92))}`)
          .waitFor();
        equal(
          await box(g).getByRole("button", { name: "Continue" }).isEnabled(),
          true,
          "a couple can go on",
        );

        await shut.getByRole("button", { name: "Open again" }).click();
        await shut.waitFor({ state: "detached" });
        equal(await free(), [], "all free again");
      },

    "the list of villas closes a room or an entire villa for some dates":
      async (visit) => {
        const p = await owner(visit, "#villas");
        const close = async (name) => {
          await p
            .locator("tr", { hasText: name })
            .getByRole("button", { name: "Close" })
            .click();
          await box(p).locator('input[name="startDate"]').fill(day(170));
          await box(p).locator('input[name="endDate"]').fill(day(172));
        };
        const free = async (slug) => {
          const x = await (
            await fetch(
              `${API}/api/public/properties/${await villaId(slug)}/availability?from=${day(169)}&to=${day(172)}`,
            )
          ).json();
          return x.map((d) => d.freeRoomIds.length).join();
        };
        await close("VNCT Villa 28");
        const tick = (name) => box(p).getByRole("checkbox", { name });
        equal(await tick("Entire villa").isChecked(), true, "villa first");
        await tick("Room 3").check();
        await button(p, "Close dates").click();
        await closed(p);
        await close("Sky Heaven");
        await button(p, "Close dates").click();
        await closed(p);
        equal(await free("vnct-28"), "3,2,2,3", "one room, two nights");
        equal(await free("sky-heaven"), "3,0,0,3", "all rooms, two nights");
        for (const [text, slug] of [
          ["VNCT Villa 28, Room 3", "vnct-28"],
          ["Sky Heaven", "sky-heaven"],
        ]) {
          const line = p.locator(".row", { hasText: text }).last();
          await line.getByRole("button", { name: "Open again" }).click();
          await p.waitForFunction(
            (x) =>
              ![...document.querySelectorAll(".row")].some((r) =>
                r.innerText.startsWith(x),
              ),
            text,
          );
          equal(await free(slug), "3,3,3,3", "open again");
        }
      },

    "the availability page tells web, walk-in and call bookings apart": async (
      visit,
    ) => {
      const p = await owner(visit);
      await newBooking(p, {
        villa: "Anu Garden",
        room: "Room 1",
        from: day(65),
        to: day(67),
        name: "Caller",
      });
      await button(p, "Availability").click();
      const [now, coming] = [0, 1].map((i) => p.locator("table").nth(i));
      const line = (table) => table.locator("tr", { hasText: "Caller" });
      await p.locator('input[aria-label="Day"]').fill(day(66));
      for (const text of [
        "Anu Garden",
        "Booked",
        "Call booking",
        date(day(65)),
        "2:00 pm",
        date(day(67)),
        "11:00 am",
      ])
        await line(now).getByText(text).first().waitFor();
      // Another test adds a villa, so the number of villas is not fixed
      const names = await now
        .locator("tbody tr td:first-child")
        .allInnerTexts();
      equal(
        names.filter((x) => x.startsWith("Anu Garden")).length,
        2,
        "one line for the booked room and one for the rooms left",
      );
      equal(new Set(names).size, names.length, "no villa twice");
      await now
        .locator("tr", { hasText: "White Villa" })
        .getByText("Free")
        .waitFor();
      await button(p, "Next day").click();
      await line(now).waitFor({ state: "detached" });
      await line(coming).waitFor();
      await button(p, "Walk-in booking").click();
      await line(coming).waitFor({ state: "detached" });
      await button(p, "Call booking").click();
      await line(coming).getByRole("button", { name: "Caller" }).click();
      await button(p, "Delete booking").click();
      await p.locator('input[name="q"]').waitFor();
    },

    "a receptionist sees only the work and the villa they were given": async (
      visit,
    ) => {
      const [p, r] = [
        await owner(visit, "#guests"),
        await visit({ quiet: [/403/] }),
      ];
      await register(r, "Front Desk");
      // The panel has no page for staff; the backend still knows them
      const desk = (await asUser(r, "/api/me")).body.profile.id;
      const give = async (role, propertyIds) =>
        equal(
          (
            await asUser(p, "/api/admin/staff/" + desk, "PUT", {
              role,
              propertyIds,
              canEditPrices: false,
              canApproveRefunds: false,
              active: true,
            })
          ).status,
          200,
          "role " + role,
        );
      await give("RECEPTIONIST", [await villaId("white-villa")]);
      await r.goto(SITE + "/admin");
      await heading(r, "Bookings");
      equal(
        await r.locator("aside button").allInnerTexts(),
        [
          "Bookings",
          "Availability",
          "Enquiries",
          "Queries",
          "Villas",
          "Guests",
          "Sign out",
        ],
        "sections",
      );
      await button(r, "Villas").click();
      await r.locator("tbody tr").first().waitFor();
      equal(
        await r.locator("tbody tr").count(),
        1,
        "only the villa they work at",
      );
      equal(await button(r, "Add villa").count(), 0, "no new villas");
      await r.goto(SITE + "/admin#home");
      await heading(r, "Not available");
      equal(
        (await asUser(r, "/api/admin/staff")).status,
        403,
        "the backend refuses as well",
      );
      await give("CUSTOMER", []);
      await r.goto("about:blank");
      await r.goto(SITE + "/admin");
      await heading(r, "Staff only");
    },

    "contact details, announcement and concierge answers appear on the website":
      async (visit) => {
        const [p, q] = [await owner(visit), await visit()];
        const write = async (key, value) =>
          equal(
            (await asUser(p, "/api/admin/content/" + key, "PUT", value)).status,
            200,
            key,
          );
        // The website's own details stand there as long as the desk has saved none
        const links = async (page) => {
          await q.goto(SITE + page);
          const all = q.locator(".contactDetails a");
          await all.first().waitFor();
          return all.evaluateAll((x) => x.map((a) => a.href));
        };
        const instagram = "https://www.instagram.com/ecr__beachstays.in";
        for (const page of ["/contact", "/about"])
          equal(
            await links(page),
            [
              "tel:+919789940301",
              "https://wa.me/919789940301",
              "tel:+917305082136",
              "https://wa.me/917305082136",
              instagram,
            ],
            "links on " + page,
          );
        await write("contact", {
          phone: "+91 44 1234 5678",
          whatsapp: "+91 98765 43210",
          email: "stay@example.com",
          address: "",
        });
        await write("announcement", {
          text: "Pongal week is open for booking.",
        });
        const question = "Is parking free? " + Date.now();
        await write("concierge", {
          items: [{ question, answer: "Yes, at every villa." }],
        });
        await q.goto(SITE + "/contact");
        await q
          .locator('.contactDetails a[href="https://wa.me/919876543210"]')
          .waitFor();
        await q.locator(`.contactDetails a[href="${instagram}"]`).waitFor();
        await q.goto(SITE + "/villas");
        await q.getByText("Pongal week is open for booking.").waitFor();
        await q.goto(SITE + "/contact");
        await button(q, "Open guide").click();
        await button(q, question).click();
        await q.getByText("Yes, at every villa.").waitFor();
        await write("concierge", { items: [] });
        await write("contact", {});
      },

    "a guest reviews a finished stay": async (visit) => {
      const [p, g] = [await owner(visit), await visit()];
      await register(g, "Happy Guest");
      const v = await (
        await fetch(API + "/api/public/properties/white-villa")
      ).json();
      const from = today();
      const stay = {
        propertyId: v.id,
        mode: "ROOMS",
        roomIds: [],
        checkIn: from,
        checkOut: addDays(from, 1),
        adults: 2,
        children: 0,
        addons: [],
        couponCode: null,
        nonRefundable: false,
      };
      const nights = await (
        await fetch(
          `${API}/api/public/properties/${v.id}/availability?from=${from}&to=${from}`,
        )
      ).json();
      stay.roomIds = [nights[0].freeRoomIds[0]];
      const { quote } = (await asUser(g, "/api/public/quote", "POST", stay))
        .body;
      const b = (
        await asUser(g, "/api/bookings", "POST", {
          stay,
          guestName: "Happy Guest",
          guestPhone: "9876543210",
          specialRequests: "",
          expectedTotal: quote.total,
        })
      ).body;
      await g.goto(SITE + "/account#booking/" + b.id);
      await button(g, /^Pay ₹/).click();
      await g.locator("#rzp-pay").click();
      await button(g, "Download voucher").waitFor();
      await p.goto(SITE + "/admin#bookings/" + b.id);
      await button(p, "Check in").click();
      await button(p, "Check out").click();
      await p
        .locator(".row", { hasText: /^Status/ })
        .getByText("Stay completed")
        .waitFor();
      await g.reload();
      await button(g, "Write a review").click();
      const words = "Lovely mornings " + Date.now();
      await box(g).locator('select[name="rating"]').selectOption("5");
      await box(g).locator('textarea[name="comment"]').fill(words);
      await button(g, "Post review").click();
      await g
        .getByText("Thank you. Your review is on the villa's page.")
        .waitFor();
      await g.goto(SITE + "/villas/white-villa");
      await g.locator(".review", { hasText: words }).waitFor();
    },

    "gallery: a photo and a video come in, one of them and a built-in one go":
      async (visit) => {
        const p = await owner(visit, "#gallery", { quiet: [/status of 404/] }),
          q = await visit({ moving: true });
        const file = p.locator('input[type="file"]'),
          tile = (name) => p.locator(".pictures figure", { hasText: name }),
          stamp = String(Date.now()).slice(-6);
        await p.locator(".pictures figure").first().waitFor();
        // Something that is no photo is refused before anything is sent
        await file.setInputFiles({
          name: "a.jpg",
          mimeType: "image/jpeg",
          buffer: Buffer.from([255, 216, 255, 217]),
        });
        await p.locator('input[name="name"]').fill("Broken");
        await button(p, "Add to gallery").click();
        await p.getByText(/a\.jpg cannot be opened/).waitFor();

        await p
          .locator('select[name="villaId"]')
          .selectOption({ label: "White Villa" });
        await p.locator('select[name="place"]').selectOption("pool");
        const add = async (path, name) => {
          await file.setInputFiles(path);
          await p.locator('input[name="name"]').fill(name);
          await button(p, "Add to gallery").click();
          await tile(name).waitFor();
          await p.locator(".formActions .primary:enabled").waitFor();
        };
        await add("public/media/white-villa/pool-1600.webp", "Photo " + stamp);
        await add("public/media/white-villa/waterfall.mp4", "Video " + stamp);

        // Guests see both, in their real shapes, and the video runs
        const wall = (name) => q.locator(".wall button", { hasText: name });
        await q.goto(SITE + "/gallery");
        await wall("Photo " + stamp).waitFor();
        await button(q, "Swimming pools").click();
        const photo = wall("Photo " + stamp).locator("img");
        await photo.scrollIntoViewIfNeeded();
        await q.waitForFunction(
          (alt) =>
            [...document.querySelectorAll(".wall button")]
              .find((x) => x.textContent.includes(alt))
              ?.querySelector("img")?.naturalWidth > 0,
          "Photo " + stamp,
        );
        await wall("Video " + stamp).click();
        await q.waitForFunction(() => {
          const v = document.querySelector(".viewer video");
          return (
            v?.src.includes("/storage/v1/object/public/gallery/") &&
            v.currentTime > 0.2
          );
        });
        await q.keyboard.press("Escape");
        // They are on the page of the villa as well
        await q.goto(SITE + "/villas/white-villa");
        await q.locator("h2", { hasText: "Latest photos" }).waitFor();

        await tile("Photo " + stamp)
          .getByRole("button", { name: "Delete" })
          .click();
        await tile("Photo " + stamp).waitFor({ state: "detached" });
        await tile("Video " + stamp)
          .getByRole("button", { name: "Delete" })
          .click();
        await tile("Video " + stamp).waitFor({ state: "detached" });

        // A built-in one goes and comes back
        const first = p.locator(".pictures figure").first(),
          count = async () => {
            await q.goto(SITE + "/gallery");
            await q.locator(".wall button").first().waitFor();
            return (await q.locator(".gallery [role=status]").innerText())
              .match(/\d+/g)
              .reduce((a, b) => a + Number(b), 0);
          };
        const all = await count();
        const name = await first.locator("figcaption").innerText();
        await first.getByRole("button", { name: "Remove" }).click();
        await p.waitForFunction(
          (n) =>
            document.querySelector(".pictures figcaption").innerText !== n ||
            document.querySelector(".pictures").children.length,
          name,
        );
        await p.locator('select[aria-label="Kind"]').selectOption("removed");
        await p.locator(".pictures .off").first().waitFor();
        equal(await count(), all - 1, "one less for guests");
        await button(p, "Put back").first().click();
        await p.locator(".pictures .off").waitFor({ state: "detached" });
        equal(await count(), all, "all again");
      },

    "home page: features and words of the owner, and their times": async (
      visit,
    ) => {
      const p = await owner(visit, "#home"),
        q = await visit();
      await p
        .locator('select[aria-label="Villa"]')
        .selectOption("moon-view-resorts");
      await p
        .locator('input[name="features"]')
        .fill("Swimming pool, Karaoke, Bonfire place");
      await p.locator('textarea[name="story"]').fill("A house for long talks.");
      await button(p, "Save").last().click();
      await p.getByText("Saved. Guests see it on the home page.").waitFor();
      await q.goto(SITE + "/");
      const house = q.locator("#moon-view-resorts");
      await house.getByText("Karaoke").waitFor();
      await house.getByText("A house for long talks.").waitFor();
      equal(await house.locator("li").count(), 3, "features");

      await button(p, "Prices and times").click();
      const villa = p.locator('select[aria-label="Property"]');
      await villa.selectOption({ label: "Moon View Resorts" });
      const at = p.locator('input[name="checkInTime"]');
      await at.fill("15:30");
      await button(p, "Save times").click();
      await p.getByText("Times saved").waitFor();
      const v = await (
        await fetch(API + "/api/public/properties/moon-view-resorts")
      ).json();
      equal(
        [
          v.checkInTime.slice(0, 5),
          v.checkOutTime.slice(0, 5),
          v.maxGuests,
          v.houseRules,
          v.cancellationPolicy.length,
        ],
        ["15:30", "11:00", 10, "No loud music after 10 pm.", 0],
        "only the time has changed",
      );
      await at.fill("14:00");
      await button(p, "Save times").click();
    },

    "the owner sees stays with their times and what Razorpay received": async (
      visit,
    ) => {
      const g = await visit(),
        p = await owner(visit);
      await register(g, "Paying Guest");
      const { rooms, id } = await (
        await fetch(API + "/api/public/properties/white-villa")
      ).json();
      const pays = async (roomId, from, advanceOnly, byWebhook) => {
        const stay = {
          propertyId: id,
          mode: "ROOMS",
          roomIds: [roomId],
          checkIn: day(from),
          checkOut: day(from + 1),
          adults: 2,
          children: 0,
          nonRefundable: false,
        };
        const { quote } = (await asUser(g, "/api/public/quote", "POST", stay))
          .body;
        const b = (
          await asUser(g, "/api/bookings", "POST", {
            stay,
            guestName: "Paying Guest",
            guestPhone: "9876543210",
            specialRequests: "",
            expectedTotal: quote.total,
          })
        ).body;
        const order = (
          await asUser(g, `/api/bookings/${b.id}/checkout`, "POST", {
            advanceOnly,
          })
        ).body;
        const paid = await (
          await local("pay", { order_id: order.orderId, amount: order.amount })
        ).json();
        if (byWebhook) {
          // The guest closed the browser right after paying: only Razorpay reports it, twice
          const body = JSON.stringify({
            event: "payment.captured",
            payload: {
              payment: {
                entity: {
                  id: paid.razorpay_payment_id,
                  order_id: order.orderId,
                  status: "captured",
                  amount: order.amount,
                },
              },
            },
          });
          const report = (secret) =>
            fetch(API + "/api/webhooks/razorpay", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Razorpay-Signature": require("crypto")
                  .createHmac("sha256", secret)
                  .update(body)
                  .digest("hex"),
              },
              body,
            }).then((r) => r.status);
          equal(
            [
              await report("forged"),
              await report("hook"),
              await report("hook"),
            ],
            [401, 200, 200],
            "only Razorpay is believed",
          );
        } else
          await asUser(g, `/api/bookings/${b.id}/checkout/verify`, "POST", {
            orderId: paid.razorpay_order_id,
            paymentId: paid.razorpay_payment_id,
            signature: paid.razorpay_signature,
          });
        return order.reference;
      };
      const full = await pays(rooms[2].id, 90, false),
        part = await pays(rooms[2].id, 92, true),
        hooked = await pays(rooms[2].id, 94, false, true);
      // The owner gets one WhatsApp message for each payment
      const told = async () =>
        (await (await local("whatsapp")).json())
          .map((m) =>
            m.template.components[0].parameters.map((x) => x.text).join(" | "),
          )
          .filter((x) => [full, part, hooked].some((r) => x.includes(r)));
      for (let i = 0; i < 30 && (await told()).length < 3; i++)
        await p.waitForTimeout(500);
      equal((await told()).length, 3, "a message for each payment");
      equal(
        (await told()).every((x) =>
          /^₹[\d,]+ \| \S+ \| Paying Guest 9876543210 \| White Villa, .* \| ₹[\d,]+$/.test(
            x,
          ),
        ),
        true,
        "amount, booking, guest, stay and balance",
      );
      await p.reload();
      const row = (reference) => p.locator("tr", { hasText: reference });
      await row(full).getByText("Full payment received").waitFor();
      await row(full)
        .getByText(/by Razorpay/)
        .waitFor();
      await row(hooked).getByText("Full payment received").waitFor();
      await row(part).getByText("Advance received").waitFor();
      await row(part)
        .getByText(/to be paid/)
        .waitFor();
      await row(part)
        .getByText(date(day(92)) + " 2:00 pm")
        .waitFor();
      await row(part)
        .getByText(date(day(93)) + " 11:00 am")
        .waitFor();
      await row(part).getByRole("button", { name: part }).click();
      await p
        .locator(".row", { hasText: /^Check-out/ })
        .getByText("11:00 am")
        .waitFor();
      // The panel is black, white and red
      equal(
        await p.evaluate(() => getComputedStyle(document.body).backgroundColor),
        "rgb(0, 0, 0)",
        "black",
      );
    },
  });
})();
