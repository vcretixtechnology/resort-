// The content of the home page is there from the start, over the film; every villa's own film and room clips really play.
const fs = require("node:fs");
const { SITE, run, equal } = require("./lib.cjs");
const film = JSON.parse(fs.readFileSync("app/film.json", "utf8"));

(async () => {
  const { list } = await import("../app/data.js");
  const screens = [
    ["computer", 1440, 900],
    ["phone", 390, 812],
  ];
  const visitor = (visit, width, height, moving) =>
    visit({ width, height, moving, quiet: [/404.*vnct-35/] });
  const open = (p, route) =>
    p.goto(SITE + "/" + route, { waitUntil: "domcontentloaded" });
  /** Waits until a film moves and returns its address. */
  async function plays(p, selector) {
    await p.waitForFunction(
      (s) => {
        const v = document.querySelector(s);
        return v && v.currentTime > 0.3 && !v.paused;
      },
      selector,
      { timeout: 20000 },
    );
    if (await p.locator("video[controls]").count())
      throw new Error("There is a player bar");
    return p.evaluate(
      (s) => new URL(document.querySelector(s).currentSrc).pathname,
      selector,
    );
  }
  const tests = {};
  for (const [name, width, height] of screens) {
    const wide = width > height;
    tests["the content over the film from the start on a " + name] = async (
      visit,
    ) => {
      const p = await visitor(visit, width, height, true);
      // Counts the parts of the content that come in
      await p.addInitScript(() => {
        window.came = 0;
        document.addEventListener("transitionrun", (e) => {
          if (
            e.propertyName === "transform" &&
            e.target.closest("header, .first")
          )
            window.came++;
        });
      });
      await open(p, "");
      const began = Date.now(),
        count = wide ? 15 : 10;
      await p.waitForFunction(
        (count) => {
          const parts = [
            ...document.querySelectorAll(
              "header .logo, header nav a, header .actions > *, .headline > p, .first .bar, .first .bar button",
            ),
          ].filter((x) => x.offsetParent);
          return (
            parts.length === count &&
            [...parts, ...document.querySelectorAll("h1 span span")].every(
              (x) => {
                const { opacity, transform, visibility } = getComputedStyle(x);
                return (
                  opacity === "1" &&
                  transform === "none" &&
                  visibility === "visible"
                );
              },
            )
          );
        },
        count,
        { timeout: 20000, polling: 50 },
      );
      const waited = (Date.now() - began) / 1000;
      if (waited > 4) throw new Error(`The content took ${waited} s`);
      console.log(`      ${name}: everything in place after ${waited} s`);
      equal(
        await plays(p, ".film video"),
        `/media/opening-${wide ? "wide" : "phone"}.mp4`,
        "film",
      );
      const look = await p.evaluate(() => {
        const v = document.querySelector(".film video"),
          film = v.getBoundingClientRect();
        return {
          whole:
            film.top === 0 &&
            film.left === 0 &&
            film.width >= document.documentElement.clientWidth &&
            film.height === innerHeight,
          evening: getComputedStyle(document.querySelector(".film"), "::after")
            .opacity,
          fields: ["header", ".headline", "header .logo"].map(
            (s) => getComputedStyle(document.querySelector(s)).backgroundColor,
          ),
          came: window.came > 10,
          seconds: Math.round(v.duration),
        };
      });
      const none = "rgba(0, 0, 0, 0)";
      equal(
        look,
        {
          whole: true,
          evening: "1",
          fields: [none, none, none],
          came: true,
          seconds: Math.round(film.seconds),
        },
        "film and content",
      );
      equal(
        (await p.locator(".headline").innerText()).replace(/\s+/g, " ").trim(),
        "ECR BEACH Stays ECR, Kovalam and Nemmeli",
        "the name on the film",
      );
      equal(await p.locator("#villas .house").count(), 7, "villas");
      // Nothing holds the page: it can be scrolled and its links work
      await p.mouse.move(width / 2, height / 2);
      await p.mouse.wheel(0, 600);
      await p.waitForFunction(() => scrollY > 300);
      await p.getByRole("link", { name: "See White Villa" }).click();
      await p.waitForURL(/\/villas\/white-villa$/);
      // Someone who comes back does not see the content come in again
      await p.evaluate(() => (window.came = 0));
      await p.locator("header .logo").click();
      await p.waitForURL(SITE + "/");
      await p.locator(".bar").waitFor();
      await plays(p, ".film video");
      equal(await p.evaluate(() => window.came), 0, "coming back");
    };
    tests["every villa's own film and pictures on a " + name] = async (
      visit,
    ) => {
      const p = await visitor(visit, width, height, true);
      await open(p, "villas");
      for (const v of list) {
        const at = "#" + v.slug;
        await p.locator(at + " .two").scrollIntoViewIfNeeded();
        await p.locator(at + " .front").scrollIntoViewIfNeeded();
        // The name has come up
        await p.waitForFunction(
          (at) =>
            [...document.querySelectorAll(at + " h2 span span")].every(
              (x) => getComputedStyle(x).transform === "none",
            ),
          at,
        );
        equal(
          (await p.locator(at + " h2").textContent()).trim(),
          v.name,
          "name",
        );
        equal(
          await plays(p, at + " .front video"),
          `/media/${v.slug}/film.mp4`,
          v.name,
        );
        await p.locator(at + " .two").scrollIntoViewIfNeeded();
        await p.waitForFunction(
          (at) =>
            [...document.querySelectorAll(at + " img")].every(
              (x) => x.complete && x.naturalWidth > 0,
            ),
          at,
        );
      }
      // Only films on the screen keep their memory
      const loaded = await p.evaluate(
        () =>
          [...document.querySelectorAll("video")].filter((v) => v.src).length,
      );
      if (loaded > 3) throw new Error(loaded + " films are loaded at once");
      await p.getByRole("link", { name: "See Sky Heaven" }).click();
      await p.waitForURL(/\/villas\/sky-heaven$/);
      await p.locator("h1", { hasText: "Sky Heaven" }).waitFor();
      equal(
        await plays(p, ".film video"),
        `/media/sky-heaven/film${wide ? "-wide" : ""}.mp4`,
        "film on the villa's page",
      );
    };
    tests["every room of every villa on a " + name] = async (visit) => {
      const p = await visitor(visit, width, height, true);
      for (const v of list) {
        await open(p, "villas/" + v.slug);
        equal(
          await plays(p, ".film video"),
          `/media/${v.slug}/film${wide ? "-wide" : ""}.mp4`,
          v.name,
        );
        for (const [i, [file, caption]] of v.rooms.entries()) {
          const at = `.rooms figure:nth-child(${i + 1})`;
          await p.locator(at).scrollIntoViewIfNeeded();
          equal(await plays(p, at + " video"), `/media/${file}.mp4`, caption);
          equal(await p.locator(at).innerText(), caption, file);
        }
        equal(
          await p.evaluate(() =>
            [...document.querySelectorAll("video")].every((x) => x.loop),
          ),
          true,
          "loops",
        );
      }
    };
  }
  tests["a film that does not come keeps nobody waiting"] = async (visit) => {
    const p = await visitor(visit, 1440, 900, true);
    await p.route(/opening-/, () => {}); // never answers
    await open(p, "");
    await p
      .getByRole("button", { name: "Check availability" })
      .click({ timeout: 4000 });
  };
  tests["no film for someone who asked for less movement"] = async (visit) => {
    const p = await visitor(visit, 1440, 900, false);
    await open(p, "");
    await p.locator(".bar").waitFor();
    await p.waitForTimeout(1500);
    equal(
      await p.evaluate(() => document.querySelector(".film video").paused),
      true,
      "standing film",
    );
  };
  await run("films", tests, 2);
})();
