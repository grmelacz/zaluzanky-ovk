"use client";

import { useEffect } from "react";
import Script from "next/script";
import { PUBLIC_REGISTRATION_RECAPTCHA_ACTION } from "@/lib/recaptcha/public-registration";
import {
  requestEnterpriseRecaptchaToken,
  resetEnterpriseRecaptchaToken,
} from "@/lib/recaptcha/client-enterprise";

interface RecaptchaEnterpriseScriptProps {
  siteKey: string;
  action?: string;
  onReady?: () => void;
}

export function RecaptchaEnterpriseScript({
  siteKey,
  action = PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
  onReady,
}: RecaptchaEnterpriseScriptProps) {
  useEffect(() => {
    window.ovkOnEnterpriseRecaptchaSolved = (token: string) => {
      window.__ovkEnterpriseToken = token;
      window.ovkEnterpriseToken = token;
    };

    window.ovkOnEnterpriseRecaptchaExpired = () => {
      window.__ovkEnterpriseToken = "";
      window.ovkEnterpriseToken = "";
    };

    return () => {
      delete window.ovkOnEnterpriseRecaptchaSolved;
      delete window.ovkOnEnterpriseRecaptchaExpired;
      resetEnterpriseRecaptchaToken();
    };
  }, []);

  return (
    <div className="recaptcha-block">
      <Script
        onLoad={() => {
          onReady?.();
        }}
        src="https://www.google.com/recaptcha/enterprise.js?hl=cs"
        strategy="afterInteractive"
      />
      <div
        className="g-recaptcha recaptcha-frame"
        data-action={action}
        data-callback="ovkOnEnterpriseRecaptchaSolved"
        data-expired-callback="ovkOnEnterpriseRecaptchaExpired"
        data-sitekey={siteKey}
      />
    </div>
  );
}

export { requestEnterpriseRecaptchaToken, resetEnterpriseRecaptchaToken };
