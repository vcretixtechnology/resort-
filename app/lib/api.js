// Every call to the Spring Boot backend goes through here.
import { accessToken, refreshToken } from "./auth";

export const API = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080"
).replace(/\/+$/, "");

/** `detail` from the backend is written for guests: show it. React to `code`. */
export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields || {};
  }
}

const TIMEOUT = 45000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function send(path, { method = "GET", body, signal } = {}) {
  const attempt = async (token) => {
    const timeout = AbortSignal.timeout(TIMEOUT);
    try {
      return await fetch(API + path, {
        method,
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(
        0,
        "OFFLINE",
        "We could not reach the booking service. Check your connection and try again.",
      );
    }
  };
  const token = await accessToken();
  let response = await attempt(token);
  // The sign-in may have run out while the page was open: renew it once.
  if (response.status === 401 && token) {
    const renewed = await refreshToken();
    if (renewed) response = await attempt(renewed);
  }
  if (response.ok) return response;
  const problem = await response.json().catch(() => ({}));
  throw new ApiError(
    response.status,
    problem.code || (response.status === 401 ? "SIGN_IN" : "HTTP_ERROR"),
    response.status === 401
      ? "Please sign in again to continue."
      : problem.detail || "Something went wrong. Please try again.",
    problem.fields,
  );
}

export async function api(path, options) {
  for (let tries = 0; ; tries++) {
    try {
      const response = await send(path, options);
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    } catch (error) {
      // BUSY means nothing was saved, so asking again cannot repeat anything.
      if (error.code !== "BUSY" || tries >= 2) throw error;
      await wait(700 * (tries + 1) + Math.random() * 500);
    }
  }
}

/** Vouchers, invoices and reports need the sign-in header, so a plain link cannot fetch them. */
export async function download(path, fallbackName) {
  const response = await send(path);
  const header = response.headers.get("Content-Disposition") || "";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = header.match(/filename="([^"]+)"/)?.[1] || fallbackName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const query = (values) => {
  const q = new URLSearchParams(
    Object.entries(values).filter(([, v]) => v !== "" && v != null),
  ).toString();
  return q ? "?" + q : "";
};

let config;
/** { onlinePayments, holdMinutes }. Asked once per page. */
export function siteConfig() {
  config ||= api("/api/public/config").then(
    (c) => {
      skew = new Date(c.now) - Date.now();
      return c;
    },
    (error) => {
      config = undefined;
      throw error;
    },
  );
  return config;
}
let skew = 0;
/** The server's clock, so a hold counts down correctly on a device with the wrong time. */
export const serverNow = () => Date.now() + skew;
