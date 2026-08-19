"use client";

import { useEffect, useRef, useState } from "react";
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

type EnterpriseWidgetSize = "compact" | "normal";
const compactWidgetMediaQuery = "(max-width: 360px)";

function getEnterpriseWidgetSize(): EnterpriseWidgetSize {
  return typeof window !== "undefined" &&
    window.matchMedia(compactWidgetMediaQuery).matches
    ? "compact"
    : "normal";
}

declare global {
  interface Window {
    ovkOnEnterpriseRecaptchaLoad?: () => void;
  }
}

export function replaceRecaptchaWidgetHost(
  container: Pick<HTMLElement, "replaceChildren">,
  createElement: (tagName: "div") => HTMLDivElement = (tagName) =>
    document.createElement(tagName),
): HTMLDivElement {
  const widgetHost = createElement("div");
  widgetHost.className = "recaptcha-widget-host";
  container.replaceChildren(widgetHost);
  return widgetHost;
}

export function RecaptchaEnterpriseScript({
  siteKey,
  action = PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
  onReady,
}: RecaptchaEnterpriseScriptProps) {
  const [widgetSize, setWidgetSize] = useState<EnterpriseWidgetSize>(
    getEnterpriseWidgetSize,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetHostRef = useRef<HTMLDivElement | null>(null);
  const widgetRenderedRef = useRef(false);
  const widgetIdRef = useRef<number | null>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia(compactWidgetMediaQuery);
    const updateWidgetSize = () => setWidgetSize(getEnterpriseWidgetSize());

    updateWidgetSize();
    mediaQuery.addEventListener("change", updateWidgetSize);
    return () => mediaQuery.removeEventListener("change", updateWidgetSize);
  }, []);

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

      // Google permanently marks the exact element passed to render(). App
      // Router/Strict Mode can remount a form while retaining that element, so
      // always give each mounted form a fresh child host.
      const widgetHost = replaceRecaptchaWidgetHost(container);

      const widgetId = enterprise.render(widgetHost, {
        sitekey: siteKey,
        action,
        size: widgetSize,
        callback: window.ovkOnEnterpriseRecaptchaSolved,
        "expired-callback": window.ovkOnEnterpriseRecaptchaExpired,
      });

      widgetRenderedRef.current = true;
      widgetHostRef.current = widgetHost;
      widgetIdRef.current = widgetId;
      window.__ovkEnterpriseWidgetId = widgetId;
      window.ovkEnterpriseWidgetId = widgetId;
      onReady?.();
    };

    window.ovkOnEnterpriseRecaptchaLoad = renderWidget;
    renderWidget();

    return () => {
      const widgetId = widgetIdRef.current;
      if (widgetId !== null) {
        try {
          window.grecaptcha?.enterprise?.reset?.(widgetId);
        } catch {
          /* Google may already have disposed it. */
        }
      }
      if (window.__ovkEnterpriseWidgetId === widgetId) {
        window.__ovkEnterpriseWidgetId = null;
        window.ovkEnterpriseWidgetId = null;
      }
      // Keep global callbacks registered: a cached Enterprise script may invoke
      // its onload callback after a React development remount.
      widgetRenderedRef.current = false;
      widgetIdRef.current = null;
      widgetHostRef.current?.remove();
      widgetHostRef.current = null;
      window.__ovkEnterpriseToken = "";
      window.ovkEnterpriseToken = "";
    };
  }, [action, onReady, siteKey, widgetSize]);

  return (
    <div className="recaptcha-block">
      <Script
        id="ovk-enterprise-recaptcha"
        src="https://www.google.com/recaptcha/enterprise.js?onload=ovkOnEnterpriseRecaptchaLoad&render=explicit&hl=cs"
        strategy="afterInteractive"
      />
      <div className="recaptcha-frame" ref={containerRef} />
    </div>
  );
}

export { requestEnterpriseRecaptchaToken, resetEnterpriseRecaptchaToken };
