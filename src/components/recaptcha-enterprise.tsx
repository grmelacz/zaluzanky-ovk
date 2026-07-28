"use client";

import { useEffect, useRef } from "react";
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

declare global {
  interface Window {
    ovkOnEnterpriseRecaptchaLoad?: () => void;
  }
}

export function RecaptchaEnterpriseScript({
  siteKey,
  action = PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
  onReady,
}: RecaptchaEnterpriseScriptProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetRenderedRef = useRef(false);

  useEffect(() => {
    window.ovkOnEnterpriseRecaptchaSolved = (token: string) => {
      window.__ovkEnterpriseToken = token;
      window.ovkEnterpriseToken = token;
    };

    window.ovkOnEnterpriseRecaptchaExpired = () => {
      window.__ovkEnterpriseToken = "";
      window.ovkEnterpriseToken = "";
    };

    const renderWidget = () => {
      const container = containerRef.current;
      const enterprise = window.grecaptcha?.enterprise;

      if (!container || !enterprise || widgetRenderedRef.current) {
        return;
      }

      const widgetId = enterprise.render(container, {
        sitekey: siteKey,
        action,
        callback: window.ovkOnEnterpriseRecaptchaSolved,
        "expired-callback": window.ovkOnEnterpriseRecaptchaExpired,
      });

      widgetRenderedRef.current = true;
      window.__ovkEnterpriseWidgetId = widgetId;
      window.ovkEnterpriseWidgetId = widgetId;
      onReady?.();
    };

    window.ovkOnEnterpriseRecaptchaLoad = renderWidget;
    renderWidget();

    return () => {
      delete window.ovkOnEnterpriseRecaptchaLoad;
      delete window.ovkOnEnterpriseRecaptchaSolved;
      delete window.ovkOnEnterpriseRecaptchaExpired;
      widgetRenderedRef.current = false;
      resetEnterpriseRecaptchaToken();
    };
  }, [action, onReady, siteKey]);

  return (
    <div className="recaptcha-block">
      <Script
        src="https://www.google.com/recaptcha/enterprise.js?onload=ovkOnEnterpriseRecaptchaLoad&render=explicit&hl=cs"
        strategy="afterInteractive"
      />
      <div className="recaptcha-frame" ref={containerRef} />
    </div>
  );
}

export { requestEnterpriseRecaptchaToken, resetEnterpriseRecaptchaToken };
