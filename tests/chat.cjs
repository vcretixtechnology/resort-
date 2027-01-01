// The chat on every guest page, and "Send your query" up to the owner's list, in a real browser.
const { SITE, API, run, button, signIn, asUser, equal } = require("./lib.cjs");

(async () => {
  const { addDays, today, weekdayDate } = await import("../app/lib/format.js");
  const { list } = await import("../app/data.js");
  const day = (n) => addDays(today(), n + Number(process.env.SHIFT || 0));
  const cat = (p) => p.getByRole("button", { name: "Chat with us" });
  const chat = (p) => p.getByRole("dialog", { name: "Chat" });
  const last = (p) => p.locator(".said > div:not(.mine)").last();
  async function open(p, page = "/contact") {
    await p.goto(SITE + page);
    await cat(p).click();
    await chat(p).waitFor();
  }
  /** Writes a question, and gives the words of the answer. */
  async function ask(p, question) {
    const count = await p.locator(".said > div:not(.busy)").count();
    await p.locator('.chat input[name="question"]').fill(question);
    await p.keyboard.press("Enter");
    await p.waitForFunction(
      (n) =>
        !document.querySelector(".busy") &&
        document.querySelectorAll(".said > div").length === Math.min(n + 2, 40),
      count,
    );
    return last(p).locator("p").first().innerText();
  }
  const has = (text, ...parts) => {
    for (const x of parts)
      if (!text.includes(x))
        throw new Error(`"${x}" is missing in the answer:\n${text}`);
  };

  await run("chat", {
    "it is on every guest page, goes along, closes, and can be hidden": async (
      visit,
    ) => {
      const p = await visit();
      for (const page of [
        "",
        "villas",
        "villas/vnct-28",
        "gallery",
        "about",
        "contact",
        "terms",
        "privacy",
        "cancellation",
        "account",
      ]) {
        await p.goto(SITE + "/" + page, { waitUntil: "domcontentloaded" });
        await cat(p).waitFor();
      }
      await cat(p).click();
      await chat(p).waitFor();
      equal(
        await p
          .locator('.chat input[name="question"]')
          .evaluate((x) => x === document.activeElement),
        true,
        "ready to write",
      );
      await ask(p, "cancellation policy");
      await p.goto(SITE + "/gallery");
      await chat(p).getByText("Cancelled bookings are not refunded.").waitFor();
      await p.keyboard.press("Tab");
      await p.locator('.chat input[name="question"]').press("Escape");
      await chat(p).waitFor({ state: "detached" });
      await cat(p).click();
      await button(p, "Close the chat").click();
      await button(p, "Hide the chat helper").click();
      await cat(p).waitFor({ state: "detached" });
      await p.goto(SITE + "/villas");
      await p.locator("main h1").first().waitFor();
      await p.waitForTimeout(800);
      equal(await cat(p).count(), 0, "stays hidden during the visit");
      const q = await visit();
      await q.goto(SITE + "/admin");
      await q.locator('input[name="password"]').waitFor();
      await q.waitForTimeout(500);
      equal(await cat(q).count(), 0, "not in the admin panel");
    },

    "it answers with the prices, rules and numbers of the moment": async (
      visit,
    ) => {
      const p = await visit();
      await open(p);
      has(
        await ask(p, "What is the price of VNCT Villa 28?"),
        "Friday: ₹9,000",
        "Saturday: ₹10,000 for 15 guests",
        "Each extra guest ₹500 a night, up to 20 guests",
        "₹1,500, each extra guest ₹500, up to 4 guests in a room",
      );
      has(
        await ask(p, "extra person charge at vnct 28"),
        "each extra guest ₹500 a night",
        "10 guests included, 15 on Saturday night",
        "One guest pays the same price.",
      );
      has(
        await ask(p, "18 people at vnct 28"),
        "18 guests fit in the entire villa here",
        "every night",
        "each extra guest ₹500",
      );
      has(await ask(p, "price of white villa"), "White Villa", "₹12,000");
      has(
        await ask(p, "do you give refund if I cancel"),
        "not refunded",
        "contact the owner",
      );
      equal(
        [
          await last(p).locator('a[href^="tel:"]').count(),
          await last(p).locator('a[href="/cancellation"]').count(),
        ],
        [2, 1],
        "the owner's numbers and the page about cancelling",
      );
      has(await ask(p, "check in time"), "2:00 pm", "11:00 am");
      has(await ask(p, "owner number"), "Mohamed Wasim");
      equal(
        await last(p)
          .locator(".contactDetails a")
          .evaluateAll((x) => x.map((a) => a.href)),
        [
          "tel:+919789940301",
          "https://wa.me/919789940301",
          "tel:+917305082136",
          "https://wa.me/917305082136",
          "https://www.instagram.com/ecr__beachstays.in",
        ],
        "both numbers",
      );
      // Where a villa is, with its own map
      const maps = () =>
        last(p)
          .locator('a[target="_blank"]')
          .evaluateAll((x) => x.map((a) => [a.innerText, a.href]));
      const white = list.find((v) => v.slug === "white-villa");
      has(await ask(p, "where is white villa"), "White Villa is in Nemmeli");
      equal(await maps(), [["Open in Google Maps", white.map]], "its map");
      // Without a name it is still about the same villa
      has(await ask(p, "location"), "White Villa is in Nemmeli");
      has(await ask(p, "location of all villas"), "Vadanemmeli: Anu Garden");
      equal(
        await maps(),
        list.map((v) => ["Map: " + v.name, v.map]),
        "a map for each villa",
      );
      has(
        await ask(p, "address of row villa and sky heaven"),
        "Kovalam: Sky Heaven, Row Villa 35",
      );
      // What nobody here knows is not made up
      has(await ask(p, "can I bring my dog?"), "ask the owner");
      has(await ask(p, "31 feb"), "I do not know that date");
      for (const odd of [
        "???",
        "<b>hi</b>",
        "x".repeat(500),
        "🙂",
        "((((",
        "28",
        "'; drop table",
      ])
        has(await ask(p, odd), "");
    },

    "a villa closed or booked in the admin panel is not free in the chat":
      async (visit) => {
        const [desk, p] = [await visit(), await visit()];
        await signIn(desk, "owner@example.com");
        const v = await (
          await fetch(API + "/api/public/properties/anu-garden")
        ).json();
        const [from, to] = [day(150), day(152)];
        await open(p);
        const question = `is anu garden free from ${from} to ${to}`;
        has(
          await ask(p, question),
          "Yes, Anu Garden is free",
          weekdayDate(from),
          "for 2 nights",
        );
        const closed = await asUser(
          desk,
          `/api/admin/properties/${v.id}/blocks`,
          "POST",
          { startDate: from, endDate: to, reason: "Painting" },
        );
        equal(closed.status < 300, true, "closed");
        const no = await ask(p, question);
        has(
          no,
          "Sorry, the entire Anu Garden is not free",
          `next free night is ${weekdayDate(to)}`,
          "Chess Villa: ",
        );
        if (no.includes("Painting"))
          throw new Error("The reason is for the owner only");
        has(
          await ask(p, `which villas are free from ${from} to ${to}`),
          "Not free: Anu Garden",
        );
        // The same by pressing: a villa, then its dates
        await ask(p, "anu garden price");
        await last(p).getByRole("button", { name: "Free dates" }).click();
        await last(p).locator('input[name="from"]').fill(from);
        await last(p).getByRole("button", { name: "Check" }).click();
        await last(p)
          .getByText("Sorry, the entire Anu Garden is not free")
          .waitFor();
        for (const b of (await asUser(desk, "/api/admin/blocks")).body)
          if (b.reason === "Painting" && b.propertyName === "Anu Garden")
            await asUser(desk, "/api/admin/blocks/" + b.id, "DELETE");
        has(await ask(p, question), "Yes, Anu Garden is free");
      },

    "weekdays, weekends, weeks and months are answered night by night": async (
      visit,
    ) => {
      const [desk, p] = [await visit(), await visit()];
      await signIn(desk, "owner@example.com");
      const v = await (
        await fetch(API + "/api/public/properties/white-villa")
      ).json();
      const { rupees, weekday } = await import("../app/lib/format.js");
      /** What a guest finds who books this one night: asked from the booking, not from the calendar of the chat. */
      const real = async (d) =>
        (
          await (
            await fetch(
              `${API}/api/public/properties?checkIn=${d}&checkOut=${addDays(d, 1)}&adults=2`,
            )
          ).json()
        ).find((x) => x.slug === "white-villa").whole;
      const row = async (d) => {
        const { available, total } = await real(d);
        return `${weekdayDate(d)}: ${available ? "free, " + rupees(total) : "not free"}`;
      };
      const rows = (days) => Promise.all(days.map(row));
      /** The answer names these nights as the booking does. Another suite may book one meanwhile: then it is asked again. */
      const same = async (question, days, ...more) => {
        for (let turn = 1; ; turn++) {
          const before = await rows(days),
            said = await ask(p, question),
            after = await rows(days);
          if (turn < 3 && before.join() !== after.join()) continue;
          has(said, ...more, ...after);
          return said;
        }
      };
      const nights = (from, n) =>
        Array.from({ length: n }, (_, i) => addDays(from, i));
      const now = today(),
        monday = addDays(now, 1 - (weekday(now) || 7)),
        weekdays = nights(now, 14).filter((d) =>
          [1, 2, 3, 4].includes(weekday(d)),
        ),
        weekend = nights(addDays(monday, weekday(now) ? 4 : 11), 3).filter(
          (d) => d >= now,
        );
      const reopen = async () => {
        for (const b of (await asUser(desk, "/api/admin/blocks")).body)
          if (b.reason === "Days test")
            await asUser(desk, "/api/admin/blocks/" + b.id, "DELETE");
      };
      await reopen(); // left over from a run that was broken off
      // One weekday and one weekend night are closed in the admin panel
      const shut = [];
      for (const days of [[...weekdays].reverse(), weekend])
        for (const d of days)
          if ((await real(d)).available) {
            shut.push(d);
            break;
          }
      equal(shut.length, 2, "a free weekday and a free weekend night");
      for (const d of shut) {
        const r = await asUser(
          desk,
          `/api/admin/properties/${v.id}/blocks`,
          "POST",
          { startDate: d, endDate: addDays(d, 1), reason: "Days test" },
        );
        equal(r.status < 300, true, "closed " + d);
      }
      const closed = shut.map((d) => `${weekdayDate(d)}: not free`);
      await open(p);
      await ask(p, "white villa price");
      // Only the word, about the villa of the question before
      for (const word of [
        "weekdays",
        "week days and avaliablity",
        "weekday price",
      ]) {
        const said = await same(
          word,
          weekdays,
          "White Villa",
          "Monday to Thursday",
          closed[0],
        );
        equal(
          said.match(/\d{4}: /g).length,
          weekdays.length,
          "only the weekdays: " + word,
        );
      }
      for (const word of ["weekend", "weened", "is it free this weekend"])
        await same(word, weekend, "White Villa", closed[1]);
      has(
        await ask(p, "and chess villa?"),
        "Chess Villa",
        weekdayDate(weekend[0]) + ": ",
      );
      await same("white villa next week", nights(addDays(monday, 7), 7));
      // Without a date: the coming seven nights, and the dates to choose
      await same("white villa availability", nights(now, 7));
      equal(
        await last(p).locator('input[name="from"]').count(),
        1,
        "date form",
      );
      // All villas in one answer
      const all = await ask(p, "all villas weekdays");
      has(all, "Anu Garden: ", "VNCT Villa 28: ");
      if (!/White Villa: ₹[\d,]+, not free on /.test(all))
        throw new Error("The closed weekday is missing:\n" + all);
      has(
        await ask(p, "white villa in december 2027"),
        "White Villa",
        "Wed, 1 Dec 2027 to Fri, 31 Dec 2027",
        "free on",
      );
      // "May" is also a word, and a date says more than a weekend
      has(
        await ask(p, "may i know the price of all villas"),
        "Entire villa, one night",
      );
      has(
        await ask(p, "couple room at vnct 28 on weekdays"),
        "VNCT Villa 28, couple room",
        "₹1,500 a room",
      );
      await reopen();
      has(
        await ask(p, "white villa weekdays"),
        `${weekdayDate(shut[0])}: free, ${rupees((await real(shut[0])).total)}`,
      );
    },

    "when nothing can be checked it says so and gives the numbers": async (
      visit,
    ) => {
      const p = await visit({ quiet: [/ERR_FAILED|Failed to load/] });
      await p.route(API + "/api/**", (r) => r.abort());
      await open(p);
      has(
        await ask(p, "price"),
        "I cannot check this at the moment",
        "ask the owner",
      );
      equal(await last(p).locator('a[href^="tel:"]').count(), 2, "numbers");
      has(await ask(p, "is white villa free tomorrow"), "I cannot check this");
      has(await ask(p, "cancellation"), "not refunded");
      // Something broken in the storage does not break the page
      await p.evaluate(() =>
        sessionStorage.setItem(
          "chat",
          '{"open":true,"messages":[{"text":{}},7,null]}',
        ),
      );
      await p.goto(SITE + "/gallery");
      await p.locator("main h1").first().waitFor();
      await chat(p).waitFor();
      has(await ask(p, "cancellation"), "not refunded");
    },

    "a query from the chat reaches the owner, who answers and deletes it":
      async (visit) => {
        const [p, desk] = [await visit(), await visit()];
        await open(p);
        const who = "Query Guest " + Date.now();
        await ask(p, "Is there a caretaker at Sky Heaven?");
        await last(p).getByRole("button", { name: "Send your query" }).click();
        const form = last(p).locator("form");
        equal(
          await form.locator("textarea").inputValue(),
          "Is there a caretaker at Sky Heaven?",
          "the question is written already",
        );
        await form.locator('input[name="fullName"]').fill(who);
        await form.locator('input[name="phone"]').fill("98765 43210");
        await form.locator("select").selectOption("Sky Heaven");
        await form.getByRole("button", { name: "Send your query" }).click();
        await last(p)
          .getByText("We have your query and will answer you on 98765 43210.")
          .waitFor();

        await signIn(desk, "owner@example.com");
        await desk.goto(SITE + "/admin");
        const tile = desk.locator(".tiles button", { hasText: "New queries" });
        await tile.waitFor();
        await tile.click();
        await desk.locator("h1", { hasText: "Queries" }).waitFor();
        const query = desk.locator(".query", { hasText: who });
        await query.getByText("Is there a caretaker at Sky Heaven?").waitFor();
        await query.getByText("Sky Heaven ·").waitFor();
        const link = new URL(
          await query
            .getByRole("link", { name: "Answer on WhatsApp" })
            .getAttribute("href"),
        );
        equal(
          link.pathname,
          "/919876543210",
          "the guest's number with the country",
        );
        await query.getByRole("button", { name: "Mark as answered" }).click();
        await query.getByRole("button", { name: "Mark as new" }).waitFor();
        await desk.locator('select[aria-label="Status"]').selectOption("NEW");
        await query.waitFor({ state: "detached" });
        await desk
          .locator('select[aria-label="Status"]')
          .selectOption("RESOLVED");
        await query.getByRole("button", { name: "Delete" }).click();
        await query.waitFor({ state: "detached" });
        await button(desk, "Enquiries").click();
        await desk.locator("h1", { hasText: "Enquiries" }).waitFor();
        equal(
          await desk.getByText(who).count(),
          0,
          "not among the booking requests",
        );
      },
  });
})();
