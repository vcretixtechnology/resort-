import { useState } from "react";
import {
  loginReady,
  newPassword,
  register,
  sendReset,
  signIn,
} from "../lib/auth";
import { Form, Notice } from "./ui";
import { Accept } from "./Visit";

const email = {
  name: "email",
  label: "Email",
  type: "email",
  required: true,
  max: 200,
  autoComplete: "email",
};
const password = (label, autoComplete) => ({
  name: "password",
  label,
  type: "password",
  required: true,
  minLength: autoComplete === "new-password" ? 8 : undefined,
  hint: autoComplete === "new-password" ? "At least 8 characters" : undefined,
  autoComplete,
});

export function NewPassword() {
  return (
    <Form
      fields={[password("New password", "new-password")]}
      submit="Save new password"
      onSubmit={(v) => newPassword(v.password)}
    />
  );
}

/** Sign in, register and reset password; without setMode only sign in. The signed-in state arrives through useSession. */
export function AuthForm({ mode, setMode }) {
  const [sent, setSent] = useState("");
  const other = (to, text) => (
    <button
      type="button"
      className="line"
      onClick={() => {
        setSent("");
        setMode(to);
      }}
    >
      {text}
    </button>
  );
  if (!loginReady)
    return (
      <Notice>
        Guest accounts are not switched on yet. Please send us an enquiry from
        the Contact page.
      </Notice>
    );
  if (sent)
    return (
      <>
        <Notice good>{sent}</Notice>
        {other("Sign in", "Go to sign in")}
      </>
    );
  if (mode === "Register")
    return (
      <>
        <Form
          key="register"
          fields={[
            {
              name: "fullName",
              label: "Full name",
              required: true,
              max: 120,
              pattern: ".*\\S.*",
              wide: true,
              autoComplete: "name",
            },
            { ...email, wide: true },
            { ...password("Password", "new-password"), wide: true },
          ]}
          submit="Create account"
          onSubmit={async (v) => {
            const result = await register(v.fullName, v.email, v.password);
            if (result === "confirm")
              setSent(
                "We sent a link to " +
                  v.email +
                  ". Open it to confirm your address, then sign in.",
              );
          }}
        >
          {other("Sign in", "I have an account")}
        </Form>
        <Accept doing="creating an account" />
      </>
    );
  if (mode === "Reset password")
    return (
      <Form
        key="reset"
        fields={[{ ...email, wide: true }]}
        submit="Send reset link"
        onSubmit={async (v) => {
          await sendReset(v.email);
          setSent(
            "If " + v.email + " has an account, a reset link is on its way.",
          );
        }}
      >
        {other("Sign in", "Back to sign in")}
      </Form>
    );
  return (
    <Form
      key="sign-in"
      fields={[
        { ...email, wide: true },
        { ...password("Password", "current-password"), wide: true },
      ]}
      submit="Sign in"
      onSubmit={(v) => signIn(v.email, v.password)}
    >
      {setMode && other("Register", "Create account")}
      {setMode && other("Reset password", "Forgot password?")}
    </Form>
  );
}
