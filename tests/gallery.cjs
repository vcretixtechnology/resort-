// The gallery: every photo and film is there once, each name shows its own, and one opens over the whole screen.
const { SITE, run, equal, button } = require("./lib.cjs");
const items = require("../app/gallery.json");

const at = (width, height, columns) => async (visit) => {
  const p = await visit({ width, height, quiet: [/:8080/], moving: true });
  await p.goto(SITE + "/gallery", { waitUntil: "domcontentloaded" });
  const tiles = p.locator(".wall button");
  await tiles.first().waitFor();
  equal(await p.locator(".wall > div").count(), columns, "columns");
  const all = async (want, what) => {
    for (let i = 0; i < 80 && (await tiles.count()) < want; i++) {
      await p.evaluate(() =>
        scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
      );
      await p.waitForTimeout(60);
    }
    equal(await tiles.count(), want, what);
  };
  await all(items.length, "photos and films under All");
  const broken = await p.evaluate(async () => {
    const pictures = [...document.querySelectorAll(".wall img")];
    const lost = await Promise.all(
      pictures.map(async (x) => ((await fetch(x.src)).ok ? "" : x.src)),
    );
    return lost.filter(Boolean);
  });
  equal(broken.length, 0, "photos that do not load");
  const names = p.locator(".choices div button");
  const seen = new Set();
  for (let i = 1; i < (await names.count()); i++) {
    await names.nth(i).click();
    const name = await names.nth(i).textContent();
    const said = await p.locator(".gallery [role=status]").textContent();
    const want = said.match(/\d+/g).reduce((a, b) => a + Number(b), 0);
    if (!want) throw new Error(name + " is empty");
    seen.add(name);
    if (i % 4 === 1) await all(want, name);
  }
  equal(seen.size, 18, "names");
  await names.nth(0).click();
  await p.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await tiles.first().click();
  const caption = p.locator(".viewer strong");
  await caption.waitFor();
  const first = await p.locator(".viewer .big").getAttribute("style");
  await button(p, "Next").click();
  const next = await p.locator(".viewer .big").getAttribute("style");
  if (next === first) throw new Error("Next shows the same picture");
  await p.keyboard.press("ArrowLeft");
  equal(await p.locator(".viewer .big").getAttribute("style"), first, "back");
  const fits = await p.evaluate(() => {
    const b = document.querySelector(".big").getBoundingClientRect(),
      c = document.querySelector(".viewer figcaption").getBoundingClientRect();
    return (
      b.top >= 0 &&
      b.left >= 0 &&
      b.right <= innerWidth &&
      c.bottom <= innerHeight
    );
  });
  equal(fits, true, "the picture and its name fit on the screen");
  await p.keyboard.press("Escape");
  await p.locator(".viewer").waitFor({ state: "detached" });
  // A film opens and runs
  await names.nth(1).click();
  await tiles.first().click();
  await p.waitForFunction(
    () => document.querySelector(".viewer video")?.currentTime > 0.2,
  );
  await p.mouse.click(3, 3);
  await p.locator(".viewer").waitFor({ state: "detached" });
  equal(
    await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth <= 1,
    ),
    true,
    "nothing is wider than the screen",
  );
};
run("gallery", {
  computer: at(1440, 900, 3),
  tablet: at(1024, 768, 3),
  phone: at(390, 844, 2),
  "small phone": at(320, 640, 2),
});
