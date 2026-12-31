// Guest accounts, contact form and concierge in a real browser.
const {
  SITE,
  API,
  LOCAL,
  run,
  button,
  title,
  fillSignIn,
  signIn,
  register,
  asUser,
  equal,
} = require("./lib.cjs");

(async () => {
  const { addDays, date, today } = await import("../app/lib/format.js");
  const day = (n) => addDays(today(), n + Number(process.env.SHIFT || 0));
  const alert = (p, text) =>
    p.locator('.notice[role="alert"]', { hasText: text }).waitFor();
  /** Books through the backend, for tests that are about what comes after. */
  async function hold(p, slug, from, to, name = "Room 1") {
    const v = await (
      await fetch(API + "/api/public/properties/" + slug)
    ).json();
    const stay = {
      propertyId: v.id,
      mode: "ROOMS",
      roomIds: [v.rooms.find((r) => r.name === name).id],
      checkIn: from,
      checkOut: to,
      adults: 2,
      children: 0,
      addons: [],
      couponCode: null,
      nonRefundable: false,
    };
    const { quote } = (await asUser(p, "/api/public/quote", "POST", stay)).body;
    const made = await asUser(p, "/api/bookings", "POST", {
      stay,
      guestName: "Test Guest",
      guestPhone: "9876543210",
      specialRequests: "",
      expectedTotal: quote.total,
    });
    equal(made.status, 201, "booking");
    return made.body;
  }

  await run("account", {
    "wrong password, taken email and unconfirmed email are explained": async (
      visit,
    ) => {
      const p = await visit({ quiet: [/422.*signup/] });
      await p.goto(SITE + "/account");
      await fillSignIn(p, "guest@example.com", "wrong-password");
      await p.locator('.notice[role="alert"]').waitFor();
      equal(
        await p.locator('input[name="email"]').inputValue(),
        "guest@example.com",
        "email stays",
      );
      await button(p, "Register").click();
      const fill = async (email, password) => {
        await p.locator('input[name="fullName"]').fill("Someone");
        await p.locator('input[name="email"]').fill(email);
        await p.locator('input[name="password"]').fill(password);
        await button(p, "Create account").last().click();
      };
      await fill("guest@example.com", "short");
      equal(
        await p.locator('input[name="password"]:invalid').count(),
        1,
        "short password",
      );
      await fill("guest@example.com", "password123");
      await p.locator('.notice[role="alert"]').waitFor();
      await fill(`new.${Date.now()}+confirm@example.com`, "password123");
      await p.getByText(/We sent a link to/).waitFor();
    },

    "a reset link sets a new password": async (visit) => {
      const p = await visit();
      const email = await register(p, "Forgetful");
      await button(p, "Sign out").click();
      await button(p, "Reset password").click();
      await p.locator('input[name="email"]').fill(email);
      await button(p, "Send reset link").click();
      await p.getByText(/a reset link is on its way/).waitFor();
      const s = await (
        await fetch(LOCAL + "/local/recovery-link?email=" + email)
      ).json();
      await p.goto("about:blank");
      await p.goto(
        `${SITE}/account#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`,
      );
      await p.locator("h1", { hasText: "New password" }).waitFor();
      await p.locator('input[name="password"]').fill("another-password");
      await button(p, "Save new password").click();
      await button(p, "Sign out").click();
      await fillSignIn(p, email, "another-password");
      await button(p, "Sign out").waitFor();
      // An old link explains itself
      const q = await visit();
      await q.goto(
        SITE +
          "/account#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      );
      await alert(q, "Email link is invalid or has expired");
    },

    "profile and staying signed in": async (visit) => {
      const p = await visit();
      await register(p, "Lakshmi");
      equal(
        await p.locator("h1").textContent(),
        "Track your booking",
        "first page",
      );
      await button(p, "Profile").click();
      await p.locator('input[name="phone"]').fill("12");
      await button(p, "Save").click();
      equal(
        await p.locator('input[name="phone"]:invalid').count(),
        1,
        "phone is checked",
      );
      await p.locator('input[name="phone"]').fill("+91 90000 11111");
      await button(p, "Save").click();
      await p.getByText("Saved", { exact: true }).waitFor();
      await p.goto(SITE + "/villas/white-villa");
      await p.locator("#prices .costs li").first().waitFor();
      equal(await button(p, "Save this villa").count(), 0, "no favourites");
      equal(
        (await asUser(p, "/api/me")).body.profile.phone,
        "+91 90000 11111",
        "phone is stored",
      );
    },

    "guests cannot see the admin panel or each other's bookings": async (
      visit,
    ) => {
      const [p, q] = [
        await visit({ quiet: [/404/] }),
        await visit({ quiet: [/403/, /404/] }),
      ];
      await Promise.all([register(p, "Alice"), register(q, "Eve")]);
      const b = await hold(p, "moon-view-resorts", day(33), day(34));
      await q.goto(SITE + "/account#booking/" + b.id);
      await q.locator('.notice[role="alert"]').waitFor();
      equal(await q.getByText(b.reference).count(), 0, "nothing leaks");
      await q.goto(SITE + "/admin");
      await q.locator("h1", { hasText: "Staff only" }).waitFor();
      equal(
        (await asUser(q, "/api/admin/bookings")).status,
        403,
        "the backend refuses as well",
      );
      await p.goto(SITE + "/account#booking/" + b.id);
      await button(p, "Cancel booking").click();
      await p.locator("dialog[open] textarea").fill("Test over");
      await p
        .locator("dialog[open] form")
        .getByRole("button", { name: "Cancel booking" })
        .click();
      await p.getByText("Your booking is cancelled.").waitFor();
    },

    "nothing stands over the Pay button, on a computer and on a phone": async (
      visit,
    ) => {
      const p = await visit({ width: 1280, height: 850 });
      await register(p, "Pay Button");
      const b = await hold(p, "moon-view-resorts", day(37), day(38));
      await p.goto(SITE + "/account#booking/" + b.id);
      for (const [width, height] of [
        [1280, 850],
        [390, 844],
      ]) {
        await p.setViewportSize({ width, height });
        const pay = button(p, /^Pay ₹/);
        await pay.waitFor();
        for (const share of [1, 0.93, 0.87]) {
          await pay.evaluate(
            (x, share) =>
              scrollTo(
                0,
                scrollY +
                  x.getBoundingClientRect().bottom -
                  innerHeight * share,
              ),
            share,
          );
          await p.waitForTimeout(700);
          const covered = await pay.evaluate((x) => {
            const words = document.createRange();
            words.selectNodeContents(x);
            const a = words.getBoundingClientRect(),
              c = document.querySelector(".wake").getBoundingClientRect();
            return a.right > c.left && a.bottom > c.top && a.top < c.bottom;
          });
          if (covered) throw new Error("The cat covers Pay at " + width);
        }
      }
      await asUser(p, "/api/bookings/" + b.id + "/cancel", "POST", {
        reason: "Test over",
        expectedRefund: 0,
      });
    },

    "a guest asks for a change and the owner answers": async (visit) => {
      const [p, owner] = [await visit(), await visit()];
      await Promise.all([
        register(p, "Change Asker"),
        signIn(owner, "owner@example.com"),
      ]);
      const b = await hold(p, "moon-view-resorts", day(35), day(36));
      const paid = await asUser(p, `/api/bookings/${b.id}/checkout`, "POST", {
        advanceOnly: false,
      });
      const answer = await (
        await fetch(LOCAL + "/local/pay", {
          method: "POST",
          body: JSON.stringify({
            order_id: paid.body.orderId,
            amount: paid.body.amount,
          }),
        })
      ).json();
      equal(
        (
          await asUser(p, `/api/bookings/${b.id}/checkout/verify`, "POST", {
            orderId: answer.razorpay_order_id,
            paymentId: answer.razorpay_payment_id,
            signature: answer.razorpay_signature,
          })
        ).body.status,
        "CONFIRMED",
        "paid",
      );
      await p.goto(SITE + "/account#booking/" + b.id);
      await button(p, "Ask for a change").click();
      await p
        .locator("dialog[open] textarea")
        .fill("Can we stay one more night?");
      await button(p, "Send").click();
      await p.getByText("We have your request.").waitFor();
      await owner.goto(SITE + "/admin#enquiries");
      await owner
        .locator("tr", { hasText: "Change Asker" })
        .or(owner.locator("tr", { hasText: b.reference }))
        .first()
        .getByRole("button")
        .first()
        .click();
      await owner.getByText("Can we stay one more night?").waitFor();
      await owner
        .locator('textarea[name="message"]')
        .fill("Yes, the room is free.");
      await button(owner, "Send reply").click();
      await owner.getByText("Yes, the room is free.").waitFor();
      await button(owner, "Resolved").click();
      await owner
        .locator('button[aria-pressed="true"]', { hasText: "Resolved" })
        .waitFor();
      await button(p, "Messages").click();
      await p.locator("summary").first().click();
      await p.getByText("Yes, the room is free.").waitFor();
      await button(p, "Notifications").click();
      await p.locator(".note").first().waitFor();
    },

    "contact form and concierge": async (visit) => {
      const p = await visit();
      await p.goto(SITE + "/contact");
      await button(p, "Send your query").click();
      equal(
        await p.locator("form :invalid").count(),
        3,
        "name, phone and message are needed",
      );
      await p.locator('input[name="fullName"]').fill("Visitor");
      await p.locator('input[name="phone"]').fill("98765 43210");
      await p.locator('select[name="villa"]').selectOption("Row Villa 35");
      await p.locator('input[name="date"]').fill(day(9));
      // The owner had the field for a time taken out
      equal(await p.locator('form input[type="time"]').count(), 0, "no time");
      await p
        .locator('textarea[name="message"]')
        .fill("Do you allow dogs & cats?");
      // WhatsApp opens beside the page, at the main number, with everything written down
      await p
        .context()
        .route("https://wa.me/**", (r) => r.fulfill({ body: "WhatsApp" }));
      const opened = p.context().waitForEvent("page");
      await button(p, "Send your query").click();
      const chat = await opened;
      await chat.waitForURL(/wa\.me/);
      const url = new URL(chat.url());
      equal(url.pathname, "/919789940301", "the main number");
      equal(
        url.searchParams.get("text").split("\n"),
        [
          "Hello ECR Beach Stays,",
          "Name: Visitor",
          "Phone: 98765 43210",
          "Villa: Row Villa 35",
          "Date: " + date(day(9)),
          "Message: Do you allow dogs & cats?",
        ],
        "what the message says",
      );
      await p
        .getByText("We have your query and will answer you on 98765 43210.")
        .waitFor();
      await chat.close();
      equal(
        await p
          .getByRole("link", { name: "Open WhatsApp again" })
          .getAttribute("href"),
        url.href,
        "the link for a browser that opens no windows",
      );
      await button(p, "Open guide").click();
      await button(p, "Prices").click();
      await p
        .locator(".log")
        .getByText(/White Villa: from ₹1,500 a night/)
        .waitFor();
      await p
        .locator('select[aria-label="Language"]')
        .selectOption({ index: 1 });
      await button(p, "விலை").click();
      await p
        .locator(".log")
        .getByText(/White Villa: ஒரு இரவுக்கு ₹1,500 முதல்/)
        .waitFor();
    },
  });
})();
