// Stands in front of the Spring Boot backend: starts it, watches over it, and answers politely while it is not ready.
import { DurableObject } from "cloudflare:workers";

const PORT = 8080;
const MAX_BODY = 1024 * 1024; // photos and videos go straight to the storage, never through here
const PATIENCE = 35_000; // the website gives up after 45 seconds
const TIME_TO_ANSWER = 180_000; // Java needs its time on a small machine. After that it hangs, and is started afresh
const STAYS_ON = 60 * 60_000;

/** Kept as secrets of this Worker (cloudflare/README.md) and handed to the container when it starts. */
const SETTINGS = [
  "DB_URL",
  "DB_USERNAME",
  "DB_PASSWORD",
  "SUPABASE_URL",
  "FRONTEND_URL",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_ACCESS_KEY",
  "R2_SECRET_KEY",
  "R2_PUBLIC_URL",
  "RESEND_API_KEY",
  "MAIL_FROM",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_ID",
  "WHATSAPP_TEMPLATE",
  "WHATSAPP_LANGUAGE",
  "WHATSAPP_OWNER",
];

export default {
  fetch: (request, env) => backend(env).fetch(request),
  scheduled: (event, env) => backend(env).check(),
};

// Always the same one: unpaid holds, reminders and messages are looked after by a single backend
const backend = (env) =>
  env.BACKEND.getByName("main", { locationHint: "weur" });

export class Backend extends DurableObject {
  ready = false;

  constructor(ctx, env) {
    super(ctx, env);
    if (ctx.container?.running)
      ctx.blockConcurrencyWhile(() =>
        ctx.container.setInactivityTimeout(STAYS_ON),
      );
  }

  async fetch(request) {
    if (Number(request.headers.get("Content-Length")) > MAX_BODY)
      return problem(413, "TOO_LARGE", "This request is too large.");
    if (!(await within(this.start(), PATIENCE))) return busy();
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    // Only what Cloudflare itself says about the visitor counts: the limits per visitor depend on it
    for (const name of [...headers.keys()])
      if (/^(x-forwarded-|forwarded$|x-real-ip$)/i.test(name))
        headers.delete(name);
    headers.set(
      "X-Forwarded-For",
      request.headers.get("CF-Connecting-IP") || "0.0.0.0",
    );
    headers.set("X-Forwarded-Proto", "https");
    headers.set("X-Forwarded-Host", url.host);
    try {
      return await this.port().fetch(
        new Request("http://backend" + url.pathname + url.search, {
          method: request.method,
          headers,
          body: request.body,
          redirect: "manual",
        }),
      );
    } catch (error) {
      console.error("The backend did not answer", error);
      this.ready = false;
      // A question can be asked again. Something that was being saved may have been saved, so the guest should look first.
      return ["GET", "HEAD"].includes(request.method)
        ? busy()
        : problem(
            503,
            "UNREACHABLE",
            "We did not hear back. Please check your bookings before you try again.",
          );
    }
  }

  /** Every minute, so the backend is up again even if nobody visits the website. */
  async check() {
    if (this.ready && this.ctx.container.running && !(await this.alive()))
      this.ready = false;
    await within(this.start(), 50_000);
  }

  port = () => this.ctx.container.getTcpPort(PORT);

  async alive() {
    try {
      const answer = await this.port().fetch(
        "http://backend/actuator/health/liveness",
        { signal: AbortSignal.timeout(5000) },
      );
      await answer.body?.cancel();
      return answer.ok;
    } catch {
      return false;
    }
  }

  /** True once the backend takes requests. Everyone who asks meanwhile waits for the same start. */
  start() {
    if (this.ready && this.ctx.container.running) return Promise.resolve(true);
    return (this.starting ??= this.boot().finally(() => {
      this.starting = undefined;
    }));
  }

  async boot() {
    const { container, storage } = this.ctx;
    const giveUp = Date.now() + 5 * 60_000;
    while (Date.now() < giveUp) {
      // Written down, because this object itself may be replaced while the backend starts
      let until = await storage.get("until");
      if (container.running && (await this.alive())) {
        await storage.delete("until");
        return (this.ready = true);
      }
      if (container.running && until && Date.now() > until) {
        console.error("The backend hangs: starting it again");
        await container.destroy("No answer for too long");
        until = undefined;
      }
      if (!container.running) {
        this.launch(container);
        await container.setInactivityTimeout(STAYS_ON);
        until = undefined;
      }
      if (!until) await storage.put("until", Date.now() + TIME_TO_ANSWER);
      await scheduler.wait(1500);
    }
    return false;
  }

  launch(container) {
    console.log("Starting the backend");
    const settings = SETTINGS.filter((name) => this.env[name]);
    container.start({
      enableInternet: true,
      env: {
        ...Object.fromEntries(
          settings.map((name) => [name, String(this.env[name])]),
        ),
        CORS_ORIGINS: String(this.env.CORS_ORIGINS || this.env.FRONTEND_URL),
        PORT: String(PORT),
        DB_POOL_SIZE: "5", // Supabase gives 15, and during an update two backends share them
        // Only this Worker can reach the container, so what it says about the visitor can be trusted
        SERVER_TOMCAT_REMOTEIP_INTERNAL_PROXIES: ".*",
        SERVER_TOMCAT_REMOTEIP_HOST_HEADER: "X-Forwarded-Host",
      },
    });
    container
      .monitor()
      .catch((error) => console.error("The backend stopped:", error))
      .finally(() => (this.ready = false));
  }
}

const within = (promise, ms) =>
  Promise.race([
    promise.catch((error) => {
      console.error("Could not start the backend", error);
      return false;
    }),
    scheduler.wait(ms).then(() => false),
  ]);

const problem = (status, code, detail) =>
  Response.json(
    { status, code, detail },
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
      },
    },
  );
// BUSY means that nothing was saved: the website asks again by itself
const busy = () =>
  problem(503, "BUSY", "We are busy right now. Please try again in a moment.");
