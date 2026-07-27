"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    grecaptcha?: {
      render: (
        container: HTMLElement,
        parameters: {
          sitekey: string;
          theme?: "light" | "dark";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          hl?: string;
        },
      ) => number;
      reset: (widgetId?: number) => void;
      ready?: (callback: () => void) => void;
    };
    __ovkSetRecaptchaToken?: (token: string) => void;
  }
}

interface RecaptchaCheckboxProps {
  siteKey: string;
  token: string;
  resetNonce: number;
  onTokenChange: (token: string) => void;
}

export function RecaptchaCheckbox({
  siteKey,
  token,
  resetNonce,
  onTokenChange,
}: RecaptchaCheckboxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<number | null>(null);
  const [scriptReady, setScriptReady] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      const setRecaptchaToken = (nextToken: string) => {
        onTokenChange(nextToken);
        const textarea = document.querySelector<HTMLTextAreaElement>(
          'textarea[name="g-recaptcha-response"]',
        );
        if (textarea) {
          textarea.value = nextToken;
          textarea.dispatchEvent(new Event("input", { bubbles: true }));
          textarea.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const hiddenInput = document.querySelector<HTMLInputElement>('input[name="recaptchaToken"]');
        if (hiddenInput) {
          hiddenInput.value = nextToken;
          hiddenInput.dispatchEvent(new Event("input", { bubbles: true }));
          hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
        }
      };

      window.__ovkSetRecaptchaToken = setRecaptchaToken;

      return () => {
        if (window.__ovkSetRecaptchaToken === setRecaptchaToken) {
          delete window.__ovkSetRecaptchaToken;
        }
      };
    }

    return undefined;
  }, [onTokenChange]);

  useEffect(() => {
    if (!scriptReady || !containerRef.current || widgetIdRef.current !== null) {
      return;
    }

    const grecaptcha = window.grecaptcha;

    if (!grecaptcha) {
      return;
    }

    let cancelled = false;
    let renderAttempts = 0;

    const mountWidget = () => {
      if (cancelled || widgetIdRef.current !== null || !containerRef.current) {
        return;
      }

      if (typeof window.grecaptcha?.render !== "function") {
        renderAttempts += 1;
        if (renderAttempts < 50) {
          window.setTimeout(mountWidget, 100);
        }
        return;
      }

      widgetIdRef.current = window.grecaptcha.render(containerRef.current, {
        sitekey: siteKey,
        theme: "light",
        hl: "cs",
        callback: (nextToken) => {
          onTokenChange(nextToken);
        },
        "expired-callback": () => {
          onTokenChange("");
        },
        "error-callback": () => {
          onTokenChange("");
        },
      });
    };

    if (typeof grecaptcha.ready === "function") {
      grecaptcha.ready(mountWidget);
    } else {
      mountWidget();
    }

    return () => {
      cancelled = true;
    };
  }, [onTokenChange, scriptReady, siteKey]);

  useEffect(() => {
    if (widgetIdRef.current === null || !scriptReady || resetNonce === 0) {
      return;
    }

    window.grecaptcha?.reset(widgetIdRef.current);
    if (token) {
      onTokenChange("");
    }
  }, [onTokenChange, resetNonce, scriptReady, token]);

  return (
    <div className="recaptcha-block">
      <Script
        src="https://www.google.com/recaptcha/api.js?render=explicit&hl=cs"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
      />
      <div className="recaptcha-frame" data-testid="recaptcha-widget" ref={containerRef} />
    </div>
  );
}
