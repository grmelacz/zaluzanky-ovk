"use client";

import { useState, useTransition } from "react";
import { signIn } from "next-auth/react";
import { ADMIN_LOGIN_INVALID_MESSAGE } from "@/lib/admin/messages";
import {
  RecaptchaEnterpriseScript,
  resetEnterpriseRecaptchaToken,
  requestEnterpriseRecaptchaToken,
} from "@/components/recaptcha-enterprise";

const ADMIN_LOGIN_RECAPTCHA_ACTION = "admin_login_submit";

export function AdminLoginForm({
  recaptchaSiteKey,
}: {
  recaptchaSiteKey: string;
}) {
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
          let recaptchaToken: string;
          try {
            recaptchaToken = await requestEnterpriseRecaptchaToken();
          } catch {
            setError(ADMIN_LOGIN_INVALID_MESSAGE);
            resetEnterpriseRecaptchaToken();
            return;
          }
          const result = await signIn("credentials", {
            email,
            password,
            recaptchaToken,
            callbackUrl: "/admin",
            redirect: false,
          });

          if (!result) {
            setError(ADMIN_LOGIN_INVALID_MESSAGE);
            resetEnterpriseRecaptchaToken();
            return;
          }

          if (result.error) {
            setError(ADMIN_LOGIN_INVALID_MESSAGE);
            resetEnterpriseRecaptchaToken();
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
      <RecaptchaEnterpriseScript
        action={ADMIN_LOGIN_RECAPTCHA_ACTION}
        siteKey={recaptchaSiteKey}
      />
      <button className="cta" disabled={isPending} type="submit">
        {isPending ? "Přihlašuji..." : "Přihlásit"}
      </button>
      {error ? <p className="status-error">{error}</p> : null}
    </form>
  );
}
