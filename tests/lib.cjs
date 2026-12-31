// Shared parts of the browser tests. They need the local stack and the preview; see README.md, "Tests".
const { chromium } = require("playwright");
const SITE = process.env.SITE || "http://localhost:4173",
  API = process.env.API || "http://localhost:8080",
  LOCAL = "http://localhost:54321";

// What Razorpay's window does, without Razorpay: two buttons, and a signed answer from the local stack
const RAZORPAY = `window.Razorpay = class {
  constructor(o) { this.o = o; }
  open() {
    window.opened = (window.opened || 0) + 1;
    window.lastOrder = this.o;
    const box = document.createElement("div");
    box.id = "razorpay";
    box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#fff;padding:40px";
    box.innerHTML = "<button id=rzp-pay>Pay now</button><button id=rzp-close>Close window</button>";
    document.body.append(box);
    box.querySelector("#rzp-close").onclick = () => { box.remove(); this.o.modal.ondismiss(); };
    box.querySelector("#rzp-pay").onclick = async () => {
      const r = await fetch("${LOCAL}/local/pay", { method: "POST", body: JSON.stringify({ order_id: this.o.order_id, amount: this.o.amount }) });
      const answer = await r.json();
      box.remove();
      this.o.handler(answer);
    };
  }
};`;

const problems = [];
let visitors = 0;
async function start() {
  const browser = await chromium.launch({ channel: "chrome" });
  /** A new visitor with an own address, as the backend sees it behind the hosting proxy. */
  async function visitor({
    width = 1280,
    height = 900,
    quiet = [],
    moving = false, // most visitors of the tests ask for less movement, so nothing holds them up
  } = {}) {
    const ip = `203.0.${process.pid % 250}.${++visitors}`;
    const context = await browser.newContext({
      viewport: { width, height },
      timezoneId: "Asia/Kolkata",
      reducedMotion: moving ? "no-preference" : "reduce",
    });
    await context.route(API + "/**", (r) =>
      r.continue({
        headers: { ...r.request().headers(), "x-forwarded-for": ip },
      }),
    );
    await context.route("https://checkout.razorpay.com/**", (r) =>
      r.fulfill({ contentType: "text/javascript", body: RAZORPAY }),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) =>
      problems.push(page.url() + " crashed: " + e.message),
    );
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const text = m.text() + " " + (m.location().url || "");
      if (![/status of 4(00|09|29)/, ...quiet].some((x) => x.test(text)))
        problems.push(page.url() + " console: " + text.slice(0, 300));
    });
    page.on("dialog", (d) => d.accept());
    if (process.env.TRACE)
      context.on("response", (r) => {
        if (r.url().startsWith(API) && r.request().method() !== "OPTIONS")
          console.log(
            new Date().toISOString().slice(17, 23),
            r.status(),
            r.request().method(),
            r.url().slice(API.length, API.length + 70),
          );
      });
    return page;
  }
  return { browser, visitor };
}

const button = (p, name) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
const title = (p, text) =>
  p.locator("dialog[open] h2", { hasText: text }).waitFor();
const body = (p, text) =>
  p.locator("dialog[open]").getByText(text).first().waitFor();

async function fillSignIn(p, email, password = "password123") {
  await p.locator('input[name="email"]').fill(email);
  await p.locator('input[name="password"]').fill(password);
  await p
    .locator("form")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
}
async function signIn(p, email, page = "/account") {
  await p.goto(SITE + page);
  await fillSignIn(p, email);
  await button(p, "Sign out").waitFor();
}
/** Creates an account through the real form and returns its email. */
async function register(p, name) {
  const email = `${name.toLowerCase().replace(/\W/g, "")}.${Date.now()}.${++visitors}@example.com`;
  await p.goto(SITE + "/account");
  await button(p, "Register").click();
  await p.locator('input[name="fullName"]').fill(name);
  await p.locator('input[name="email"]').fill(email);
  await p.locator('input[name="password"]').fill("password123");
  await button(p, "Create account").last().click();
  await button(p, "Sign out").waitFor();
  return email;
}
/** Calls the backend as the person signed in on this page. */
const asUser = (p, path, method = "GET", data) =>
  p.evaluate(
    async ([url, method, data]) => {
      const key = Object.keys(localStorage).find((k) =>
        localStorage[k].includes("access_token"),
      );
      const r = await fetch(url, {
        method,
        headers: {
          Authorization: "Bearer " + JSON.parse(localStorage[key]).access_token,
          ...(data && { "Content-Type": "application/json" }),
        },
        body: data && JSON.stringify(data),
      });
      const text = await r.text();
      return { status: r.status, body: text ? JSON.parse(text) : null };
    },
    [API + path, method, data],
  );
const local = (path, data) =>
  fetch(LOCAL + "/local/" + path, {
    method: "POST",
    body: JSON.stringify(data),
  });

function equal(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(
      `${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

/** Runs the named tests a few at a time and prints one line for each. */
async function run(name, tests, atOnce = 3) {
  // AT_ONCE=1 needs the least memory
  const only = process.argv[2],
    { browser, visitor } = await start(),
    waiting = Object.entries(tests).filter(([x]) => !only || x.includes(only));
  let failed = 0;
  const began = Date.now();
  await Promise.all(
    Array.from({ length: Number(process.env.AT_ONCE) || atOnce }, async () => {
      for (let next; (next = waiting.shift());) {
        const [what, test] = next,
          t = Date.now(),
          pages = [];
        try {
          await test(async (o) => {
            const p = await visitor(o);
            pages.push(p);
            return p;
          });
          console.log(
            `ok    ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`,
          );
        } catch (e) {
          failed++;
          console.log(
            `FAIL  ${what}\n      ${String(e.message).split("\n").slice(0, 6).join("\n      ")}`,
          );
          for (const [i, p] of pages.entries())
            await p
              .screenshot({
                path: `test-results/${name}-${what.replace(/\W+/g, "-").slice(0, 50)}-${i}.png`,
              })
              .catch(() => {});
        }
        for (const p of pages) await p.context().close();
      }
    }),
  );
  await browser.close();
  for (const x of new Set(problems)) console.log("PAGE ERROR " + x);
  console.log(
    `${name}: ${failed} failed, ${new Set(problems).size} page errors, ${((Date.now() - began) / 1000).toFixed(0)} s`,
  );
  process.exitCode = failed || problems.length ? 1 : 0;
}

module.exports = {
  SITE,
  API,
  LOCAL,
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
};
