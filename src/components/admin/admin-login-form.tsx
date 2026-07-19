"use client";

import { useState, useTransition } from "react";
import { signIn } from "next-auth/react";

export function AdminLoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="field-grid"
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
            setError("Přihlášení selhalo bez odpovědi serveru.");
            return;
          }

          if (result.error) {
            setError("Neplatné přihlašovací údaje.");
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
        <input autoComplete="current-password" name="password" required type="password" />
      </label>
      <button className="cta" disabled={isPending} type="submit">
        {isPending ? "Přihlašuji..." : "Přihlásit"}
      </button>
      {error ? <p className="status-error">{error}</p> : null}
    </form>
  );
}
