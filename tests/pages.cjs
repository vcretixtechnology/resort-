// Every guest page and every booking step at five screen widths: nothing may be wider than the screen, nothing may crash,
// no gradients, blur, glow or cream anywhere (the owner's wishes), and the logo is always there.
const { SITE, run, button, title, signIn, equal } = require("./lib.cjs");

(async () => {
  const { addDays, date, today } = await import("../app/lib/format.js");
  const day = (n) => addDays(today(), n + 300 + Number(process.env.SHIFT || 0));
  const routes = [
    "",
    "villas",
    "villas/white-villa",
    "villas/vnct-28",
    "resorts-in-ecr-chennai",
    "resorts-in-kovalam",
    "gallery",
    "about",
    "contact",
    "terms",
    "privacy",
    "cancellation",
    "account",
  ];

  async function fits(p, what, width) {
    const wide = await p.evaluate(() => {
      const d = document.querySelector("dialog[open]");
      return Math.max(
        document.documentElement.scrollWidth - innerWidth,
        d ? d.scrollWidth - d.clientWidth : 0,
      );
    });
    if (wide > 1) throw new Error(`${what} is ${wide} px too wide at ${width}`);
    if ([375, 1440].includes(width))
      await p.screenshot({
        path: `test-results/page-${width}-${what.toLowerCase().replace(/\W+/g, "-") || "home"}.png`,
      });
  }
  async function flat(p, what) {
    const found = await p.evaluate(() => {
      const bad = new Set();
      for (const e of document.querySelectorAll("*"))
        for (const part of [null, "::before", "::after"]) {
          const s = getComputedStyle(e, part);
          const add = (k) =>
            bad.add(`${e.localName}.${e.getAttribute("class")} ${k}`);
          for (const k of ["backgroundImage", "backgroundColor", "maskImage"])
            if (/gradient/.test(s[k])) add(k);
          if (/rgb\(255, 250, 240\)/.test(s.backgroundColor)) add("is cream");
          for (const k of ["backdropFilter", "boxShadow"])
            if (s[k] && s[k] !== "none") add(k);
          // A sharp edge of up to 2 px around words and icons over a film is fine, a glow or haze is not
          if (
            /blur\(|drop-shadow\(rgb[^)]*\) \S+ \S+ ([3-9]|\d\d)/.test(s.filter)
          )
            add("filter");
          if (/(^|, )rgb[^)]*\) \S+ \S+ ([3-9]|\d\d)/.test(s.textShadow))
            add("textShadow");
        }
      const logo = document.querySelector(".logo img");
      if (!logo?.complete || !logo.naturalWidth) bad.add("logo is missing");
      return [...bad].join(", ");
    });
    if (found) throw new Error(`${what || "home"}: ${found}`);
  }
  const at = (width) => async (visit) => {
    const p = await visit({ width, height: width < 700 ? 812 : 900 });
    for (const r of routes) {
      await p.goto(SITE + "/" + r, { waitUntil: "domcontentloaded" });
      await p.locator("h1, main h2, section h2").first().waitFor();
      await p.waitForTimeout(700); // films never let the network go quiet
      await fits(p, r, width);
      await flat(p, r);
    }
    // The cat steps aside for the words of the form's button, wherever the page is scrolled to
    await p.goto(SITE + "/contact");
    await button(p, "Chat with us").waitFor();
    for (const share of [1, 0.93, 0.87]) {
      await p.evaluate((share) => {
        const b = document.querySelector("main form .primary");
        scrollTo(
          0,
          scrollY + b.getBoundingClientRect().bottom - innerHeight * share,
        );
      }, share);
      await p.waitForTimeout(700);
      const covered = await p.evaluate(() => {
        const words = document.createRange();
        words.selectNodeContents(document.querySelector("main form .primary"));
        const a = words.getBoundingClientRect(),
          c = document.querySelector(".wake").getBoundingClientRect();
        return a.right > c.left && a.bottom > c.top && a.top < c.bottom;
      });
      if (covered) throw new Error("The cat covers the button at " + width);
    }
    // The open chat with its longest answer and its form
    await button(p, "Chat with us").click();
    const chat = p.getByRole("dialog", { name: "Chat" });
    for (const ask of ["Prices", "Contact the owner"]) {
      await chat
        .locator(".starters")
        .getByRole("button", { name: ask })
        .click();
      await chat.locator(".said .mine", { hasText: ask }).waitFor();
      await chat.locator(".busy").waitFor({ state: "detached" });
    }
    await chat.getByRole("button", { name: "Send your query" }).last().click();
    await chat.locator("form textarea").waitFor();
    const out = await chat.evaluate((c) => {
      const box = c.getBoundingClientRect();
      return [
        box.left < 0 || box.right > innerWidth || box.top < 0,
        ...[...c.querySelectorAll(".said, .said *")].map(
          (e) => e.scrollWidth - e.clientWidth > 1 && e.clientWidth > 0,
        ),
      ].filter(Boolean).length;
    });
    if (out) throw new Error(`${out} parts of the chat do not fit at ${width}`);
    await fits(p, "Chat", width);
    await flat(p, "Chat");
    await button(p, "Close the chat").click();
    await signIn(p, "guest@example.com");
    for (const tab of [
      "Booking history",
      "Messages",
      "Notifications",
      "Profile",
    ]) {
      await button(p, tab).click();
      await p.waitForTimeout(400);
      await fits(p, "account " + tab, width);
    }
    await p.goto(SITE + "/villas/white-villa");
    await button(p, "Book This Villa").first().click();
    const pick = async (iso) => {
      const target = p
        .locator("dialog[open]")
        .getByRole("button", { name: date(iso), exact: true });
      for (let i = 0; i < 14 && !(await target.count()); i++)
        await button(p, "Next month").click();
      await target.click();
    };
    await title(p, "Check-in");
    await fits(p, "Check-in", width);
    await flat(p, "Check-in");
    await pick(day(0));
    await title(p, "Check-out");
    await pick(day(2));
    await fits(p, "Check-out", width);
    await button(p, "Continue").click();
    await title(p, "Guests");
    await fits(p, "Guests", width);
    await button(p, "Continue").click();
    await title(p, "Accommodation");
    await p.getByRole("checkbox", { name: /Room 2/ }).check();
    await p.locator("dialog[open] .total").waitFor();
    await fits(p, "Accommodation", width);
    await button(p, "Continue").click();
    await title(p, "Guest details");
    await p.locator('dialog[open] input[name="phone"]').fill("9876543210");
    await p.locator("dialog[open] .total").waitFor();
    // The rules of the villa stand here, before anything is paid, and nowhere on the villa's page
    const rules = /No loud music after 10 pm\.|No smoking\./;
    await p.locator("dialog[open] summary", { hasText: "house rules" }).click();
    await p.locator("dialog[open]").getByText(rules).first().waitFor();
    if (await p.locator("main").getByText(rules).count())
      throw new Error("The villa's page shows the rules");
    await fits(p, "Guest details", width);
  };
  await run("pages", {
    ...Object.fromEntries(
      [320, 375, 768, 1024, 1440].map((w) => [w + " px wide", at(w)]),
    ),
    "terms, privacy and cancellation are linked and name the owner's numbers":
      async (visit) => {
        const p = await visit();
        const pages = ["/terms", "/privacy", "/cancellation"];
        const links = (all) => all.map((a) => a.getAttribute("href"));
        await p.goto(SITE + "/contact");
        equal(
          await p.locator(".policies a").evaluateAll(links),
          pages,
          "links on the Contact page",
        );
        await p.goto(SITE + "/account");
        await button(p, "Create account").first().click();
        equal(
          await p.locator(".accept a").evaluateAll(links),
          pages,
          "links before registering",
        );
        for (const page of pages) {
          await p.goto(SITE + page);
          equal(
            await p.locator('.policy a[href^="tel:"]').count(),
            2,
            "numbers on " + page,
          );
        }
        await p
          .getByText("To cancel a booking, please contact the owner")
          .waitFor();
      },
    "every villa shows where it is and opens on the map": async (visit) => {
      const { list } = await import("../app/data.js");
      const p = await visit();
      const read = (all) =>
        all.map((a) => [
          a.closest(".house")?.id,
          a.innerText.split("\n")[0],
          a.href,
          a.target,
        ]);
      const shown = (v, house) => [house, v.place + ", ECR", v.map, "_blank"];
      for (const page of ["", "villas"]) {
        await p.goto(SITE + "/" + page);
        equal(
          await p.locator(".place").evaluateAll(read),
          list.map((v) => shown(v, v.slug)),
          "the places on /" + page,
        );
      }
      // The practice database has no Row Villa 35
      for (const v of list.filter((v) => v.slug !== "vnct-35")) {
        await p.goto(SITE + "/villas/" + v.slug);
        equal(
          await p.locator("#location .place").evaluateAll(read),
          [shown(v, null)],
          v.name,
        );
      }
    },
  });
})();
