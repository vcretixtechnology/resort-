// The website itself needs no program: Cloudflare hands out the pages and pictures. This only answers for films and the backend.
import films from "./films.json"; // written by scripts/cloudflare.mjs: address -> [size, version]
const PIECE = 4 * 1024 * 1024; // scripts/cloudflare.mjs reads this line

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return backend(request, env);
    const film = Object.hasOwn(films, url.pathname) && films[url.pathname];
    if (film && ["GET", "HEAD"].includes(request.method))
      return play(request, env, ctx, url, film);
    return env.ASSETS.fetch(request);
  },
  /** A free server falls asleep after 15 minutes without a visitor. This looks in on it, so that no guest has to wait. */
  async scheduled(event, env) {
    if (env.API_URL)
      await fetch(env.API_URL + "/actuator/health/liveness", {
        signal: AbortSignal.timeout(90000),
      }).catch((error) => console.error("The backend sleeps", error));
  },
};

/** Whatever happens to the backend, the website gets an answer it can show. */
async function backend(request, env) {
  if (!env.API_URL)
    return problem(
      "NOT_OPEN",
      "Online booking is not open yet. Please call or WhatsApp us on 97899 40301 to book.",
    );
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(request.headers);
  // The backend only believes this address together with the key
  headers.set("X-Visitor", request.headers.get("CF-Connecting-IP") || "");
  headers.set("X-Site-Key", env.SITE_KEY || "");
  try {
    const answer = await fetch(env.API_URL + pathname + search, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      signal: AbortSignal.timeout(42000), // the website itself waits 45 seconds
    });
    // An error page of the host, not of the backend: it is starting
    if (
      answer.status >= 502 &&
      !answer.headers.get("Content-Type")?.includes("json")
    )
      throw new Error("The host answers " + answer.status);
    return answer;
  } catch (error) {
    console.error("The backend did not answer", error);
    return problem(
      "UNREACHABLE",
      "We could not reach the booking service. Please try again in a moment.",
    );
  }
}

const problem = (code, detail) =>
  Response.json(
    { status: 503, code, detail },
    {
      status: 503,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
      },
    },
  );

/**
 * Cloudflare takes files up to 25 MB and always sends whole ones, but an iPhone only plays a film it can ask for in parts.
 * So every film is stored in pieces and put together here, byte for byte the same.
 */
function play(request, env, ctx, url, [size, version]) {
  const tag = `"${version}"`;
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=86400",
    "Content-Type": "video/mp4",
    ETag: tag,
    "X-Content-Type-Options": "nosniff",
  });
  if (request.headers.get("If-None-Match") === tag)
    return new Response(null, { status: 304, headers });
  let start = 0,
    end = size - 1,
    status = 200;
  const only = request.headers.get("If-Range");
  const part =
    (!only || only === tag) &&
    /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
  if (part && (part[1] || part[2])) {
    if (part[1]) {
      start = Number(part[1]);
      if (part[2]) end = Math.min(Number(part[2]), end);
    } else start = Math.max(size - Number(part[2]), 0);
    if (start > end) {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    status = 206;
  }
  headers.set("Content-Length", String(end - start + 1));
  if (request.method === "HEAD") return new Response(null, { status, headers });
  const { readable, writable } = new FixedLengthStream(end - start + 1);
  ctx.waitUntil(
    join(env, url, start, end, writable).catch((error) => {
      // Mostly someone who left the page in the middle of a film
      console.log("Film not sent to the end:", url.pathname, String(error));
      return writable.abort(error).catch(() => {});
    }),
  );
  return new Response(readable, { status, headers });
}

async function join(env, url, start, end, writable) {
  for (let i = Math.floor(start / PIECE); i * PIECE <= end; i++) {
    const piece = await env.ASSETS.fetch(
      new URL(`/films${url.pathname}.${i}`, url),
    );
    if (!piece.ok) throw new Error("Piece " + i + " is missing");
    const from = Math.max(start - i * PIECE, 0),
      to = Math.min(end - i * PIECE + 1, PIECE);
    if (!from && end >= (i + 1) * PIECE - 1)
      await piece.body.pipeTo(writable, { preventClose: true });
    else {
      const writer = writable.getWriter();
      await writer.write(
        new Uint8Array(await piece.arrayBuffer()).subarray(from, to),
      );
      writer.releaseLock();
    }
  }
  await writable.close();
}
