"use client";

import { useState, useTransition } from "react";
import { signIn } from "next-auth/react";
import { ADMIN_LOGIN_INVALID_MESSAGE } from "@/lib/admin/messages";

export function AdminLoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="field-grid login-form"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const email = String(formData.get("email") ?? "");
        const password = String(formData.get("password") ?? "");

        setError(null);

        startTransition(async () => {
          const result = await signIn("credentials", {
            email,
            password,
            callbackUrl: "/admin",
            redirect: false,
          });

          if (!result) {
            setError(ADMIN_LOGIN_INVALID_MESSAGE);
            return;
          }

          if (result.error) {
            setError(ADMIN_LOGIN_INVALID_MESSAGE);
            return;
          }

          window.location.href = result.url ?? "/admin";
        });
      }}
    >
      <label>
        E-mail
        <input autoComplete="username" name="email" required type="email" />
      </label>
      <label>
        Heslo
        <input
          autoComplete="current-password"
          name="password"
          required
          type="password"
        />
      </label>
      <button className="cta" disabled={isPending} type="submit">
        {isPending ? "Přihlašuji..." : "Přihlásit"}
      </button>
      {error ? <p className="status-error">{error}</p> : null}
    </form>
  );
}
