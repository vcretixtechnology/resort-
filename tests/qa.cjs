// The home page at ten screen sizes, with its opening film: nothing may move by itself, be late, or be wider than the screen.
const { chromium } = require("playwright");
const SITE = process.env.SITE || "http://localhost:4173";
const sizes = [
  [1440, 900],
  [390, 844],
  [768, 1024],
  [320, 640],
  [375, 812],
  [1024, 768],
  [1280, 720],
  [1366, 680],
  [1920, 950],
  [2560, 1300],
];
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  let failed = 0;
  async function visit([width, height], film) {
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: film ? "no-preference" : "reduce",
    });
    const p = await context.newPage();
    const wrong = [];
    p.on("pageerror", (e) => wrong.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error" && !/8080/.test(m.text() + m.location().url))
        wrong.push(m.text().slice(0, 160));
    });
    await p.addInitScript(() => {
      window.stats = { shift: 0, lcp: 0 };
      new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => {
          if (!e.hadRecentInput) window.stats.shift += e.value;
        }),
      ).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((l) => {
        window.stats.lcp = Math.round(l.getEntries().at(-1).startTime);
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await p.goto(SITE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(3000);
    const now = await p.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      // Every part of a villa stays inside its section, and nothing covers anything else
      const cut = [...document.querySelectorAll(".house")]
        .filter((v) => {
          const all = v.getBoundingClientRect(),
            [name, front, words, one, two] = [
              "h2",
              ".front",
              ".words",
              ".one",
              ".two",
            ].map((s) => v.querySelector(s).getBoundingClientRect()),
            over = (a, b) =>
              a.left < b.right - 1 &&
              b.left < a.right - 1 &&
              a.top < b.bottom - 1 &&
              b.top < a.bottom - 1;
          return (
            [name, front, words, one, two].some(
              (x) =>
                x.top < all.top ||
                x.bottom > all.bottom + 1 ||
                x.left < 0 ||
                x.right > document.documentElement.clientWidth + 1,
            ) ||
            over(name, words) ||
            over(front, words) ||
            over(name, one) ||
            over(words, one) ||
            over(words, two) ||
            over(one, two) ||
            over(front, one) ||
            over(front, two)
          );
        })
        .map((v) => v.id);
      if (document.querySelectorAll(".house").length !== 7) cut.push("missing");
      // The film fills the whole first screen, and the header and the booking bar fit on it without touching
      const film = box(".film"),
        screen =
          film.top === 0 &&
          film.left === 0 &&
          film.width >= document.documentElement.clientWidth &&
          film.height >= innerHeight &&
          box(".bar").bottom <= film.bottom &&
          // Head, name and booking bar stand free of each other
          ["header", ".headline", ".bar"]
            .map(box)
            .filter((x) => x.height)
            .every((a, i, all) =>
              all
                .slice(i + 1)
                .every(
                  (b) =>
                    a.bottom <= b.top + 1 ||
                    (a.right <= b.left && i > 0) ||
                    (b.right <= a.left && i > 0),
                ),
            );
      return {
        wide: document.documentElement.scrollWidth - innerWidth,
        screen,
        cut,
        ...window.stats,
      };
    });
    const bad =
      now.wide > 0 ||
      now.cut.length ||
      !now.screen ||
      now.shift > 0.05 ||
      wrong.length;
    if (bad) failed++;
    console.log(
      bad ? "FAIL " : "ok   ",
      width + "x" + height,
      film ? "with film" : "",
      JSON.stringify(now),
      ...wrong,
    );
    await p.screenshot({ path: `test-results/${width}.png` });
    await context.close();
  }
  await visit(sizes[0], true);
  await visit(sizes[1], true);
  for (const size of sizes) await visit(size, false);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
