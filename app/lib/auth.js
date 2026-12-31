// Supabase signs people in. The backend only checks the token it issues.
import { AuthClient } from "@supabase/auth-js";
import { useSyncExternalStore } from "react";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const loginReady = !!(url && key);

let client;
function auth() {
  if (!loginReady || typeof window === "undefined") return null;
  if (!client) {
    client = new AuthClient({
      url: url + "/auth/v1",
      headers: { apikey: key },
      storageKey: "ecr-sign-in",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "implicit",
    });
    client.onAuthStateChange((event, session) => {
      // Supabase holds a lock during this callback, so do the rest after it.
      setTimeout(() => changed(event, session), 0);
    });
  }
  return client;
}

export async function accessToken() {
  const { data } = (await auth()?.getSession()) || {};
  return data?.session?.access_token;
}
export async function refreshToken() {
  const { data } = (await auth()?.refreshSession()) || {};
  return data?.session?.access_token;
}

/** For Supabase Storage, which checks by itself what this person may do. */
export const storageHeaders = async () => ({
  apikey: key,
  Authorization: "Bearer " + (await accessToken()),
});

// ----- Who is signed in, shared by every component -----

const visitor = { loading: false, user: null, profile: null, permissions: [] };
let state = { ...visitor, loading: true };
const listeners = new Set();
function set(next) {
  state = { ...state, ...next };
  listeners.forEach((tell) => tell());
}
let loadedFor;
async function changed(event, session) {
  if (event === "PASSWORD_RECOVERY") set({ recovering: true });
  if (!session) {
    loadedFor = undefined;
    return set({ ...visitor, recovering: false, error: null });
  }
  if (loadedFor === session.user.id) return;
  loadedFor = session.user.id;
  set({ user: session.user, loading: true, error: null });
  await loadProfile();
}
export async function loadProfile() {
  const who = loadedFor;
  try {
    const { api } = await import("./api");
    const me = await api("/api/me");
    if (who === loadedFor) set({ ...me, loading: false, error: null });
  } catch (error) {
    if (who === loadedFor) set({ loading: false, error });
  }
}
export const setProfile = (me) => set(me);

let started;
function subscribe(tell) {
  listeners.add(tell);
  if (!started) {
    started = true;
    if (auth()) auth().initialize();
    else set(visitor);
  }
  return () => listeners.delete(tell);
}
const server = { ...visitor, loading: true };
/** { loading, user, profile, permissions, recovering, error } */
export const useSession = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => server,
  );

// ----- Actions. Each throws an Error whose message can be shown. -----

const messages = {
  invalid_credentials:
    "No account has this email and password. New here? Press “Create account” first.",
  email_not_confirmed:
    "Please open the link in our email to confirm your address, then sign in.",
  user_already_exists: "This email already has an account. Sign in instead.",
  email_exists: "This email already has an account. Sign in instead.",
  weak_password: "Please choose a stronger password.",
  same_password: "Please choose a password you have not used here before.",
  over_email_send_rate_limit:
    "Too many emails were requested. Please wait a few minutes and try again.",
  over_request_rate_limit: "Too many attempts. Please wait a few minutes.",
  signup_disabled: "New accounts are closed at the moment.",
  user_banned: "This account cannot sign in.",
};
async function run(action) {
  if (!auth())
    throw new Error(
      "Guest accounts are not switched on yet. Please contact us.",
    );
  const { data, error } = await action(auth());
  if (error)
    throw new Error(
      messages[error.code] ||
        (error.name === "AuthRetryableFetchError"
          ? "We could not reach the sign-in service. Check your connection and try again."
          : error.message),
    );
  return data;
}
const back = () => location.origin + "/account";
export const signIn = (email, password) =>
  run((a) => a.signInWithPassword({ email, password }));
/** Resolves to "confirm" when a confirmation email was sent, otherwise "signed-in". */
export async function register(fullName, email, password) {
  const data = await run((a) =>
    a.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: back() },
    }),
  );
  // Supabase answers a repeated sign-up with a user that has no identities.
  if (data.user?.identities?.length === 0)
    throw new Error(messages.user_already_exists);
  return data.session ? "signed-in" : "confirm";
}
export const sendReset = (email) =>
  run((a) => a.resetPasswordForEmail(email, { redirectTo: back() }));
export async function newPassword(password) {
  await run((a) => a.updateUser({ password }));
  set({ recovering: false });
}
export const signOut = () => run((a) => a.signOut({ scope: "local" }));
