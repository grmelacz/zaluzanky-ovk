"use client";

declare global {
  interface Window {
    __ovkEnterpriseToken?: string;
    ovkEnterpriseToken?: string;
    __ovkEnterpriseWidgetId?: number | null;
    ovkEnterpriseWidgetId?: number | null;
    ovkOnEnterpriseRecaptchaSolved?: (token: string) => void;
    ovkOnEnterpriseRecaptchaExpired?: () => void;
    grecaptcha?: {
      enterprise?: {
        render: (
          container: string | HTMLElement,
          parameters: Record<string, unknown>,
        ) => number;
        execute: (widgetId?: number) => Promise<string>;
        getResponse: (widgetId?: number) => string;
        reset?: (widgetId?: number) => void;
        ready?: (callback: () => void) => void;
      };
    };
  }
}

const ENTERPRISE_TOKEN_TIMEOUT_MS = 10_000;

export async function requestEnterpriseRecaptchaToken(): Promise<string> {
  if (typeof window === "undefined") {
    throw new Error("reCAPTCHA Enterprise can only run in the browser.");
  }

  if (typeof document !== "undefined") {
    const globalToken = window.__ovkEnterpriseToken?.trim();

    if (globalToken) {
      return globalToken;
    }

    const hiddenTextarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="g-recaptcha-response"]',
    );
    const textareaToken = hiddenTextarea?.value.trim();

    if (textareaToken) {
      return textareaToken;
    }
  }

  const enterprise = window.grecaptcha?.enterprise;

  if (!enterprise) {
    throw new Error("reCAPTCHA Enterprise is not ready.");
  }

  const widgetId =
    window.__ovkEnterpriseWidgetId ?? window.ovkEnterpriseWidgetId ?? null;

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const timeoutId = globalThis.setTimeout(() => {
      if (settled) {
        return;
      }

      settled = true;
      reject(new Error("reCAPTCHA Enterprise token request timed out."));
    }, ENTERPRISE_TOKEN_TIMEOUT_MS);

    const resolveToken = (token: string) => {
      if (settled) {
        return;
      }

      settled = true;
      globalThis.clearTimeout(timeoutId);
      window.__ovkEnterpriseToken = token;
      window.ovkEnterpriseToken = token;
      resolve(token);
    };

    const rejectToken = (error: Error) => {
      if (settled) {
        return;
      }

      settled = true;
      globalThis.clearTimeout(timeoutId);
      reject(error);
    };

    const readResponse = () => {
      const token =
        typeof enterprise.getResponse === "function" &&
        widgetId !== null &&
        widgetId !== undefined
          ? enterprise.getResponse(widgetId)
          : typeof enterprise.getResponse === "function"
            ? enterprise.getResponse()
            : "";

      if (!token) {
        rejectToken(new Error("reCAPTCHA Enterprise token is not ready."));
        return;
      }

      resolveToken(token);
    };

    const executeWidget = async () => {
      try {
        if (
          typeof enterprise.getResponse === "function" &&
          widgetId !== null &&
          widgetId !== undefined
        ) {
          const existingResponse = enterprise.getResponse(widgetId).trim();

          if (existingResponse) {
            resolveToken(existingResponse);
            return;
          }
        }

        const executeToken = await enterprise.execute(widgetId ?? undefined);
        const token = executeToken.trim();

        if (token) {
          resolveToken(token);
          return;
        }

        readResponse();
      } catch (error) {
        rejectToken(
          error instanceof Error
            ? error
            : new Error("reCAPTCHA Enterprise token is not ready."),
        );
      }
    };

    if (typeof enterprise.ready === "function") {
      enterprise.ready(() => {
        void executeWidget();
      });
      return;
    }

    void executeWidget();
  });
}

export function resetEnterpriseRecaptchaToken() {
  if (typeof window === "undefined") {
    return;
  }

  const widgetId =
    window.__ovkEnterpriseWidgetId ?? window.ovkEnterpriseWidgetId ?? undefined;
  const reset = window.grecaptcha?.enterprise?.reset;

  window.__ovkEnterpriseToken = "";
  window.ovkEnterpriseToken = "";
  window.__ovkEnterpriseWidgetId = null;
  window.ovkEnterpriseWidgetId = null;

  if (
    typeof reset !== "function" ||
    widgetId === undefined ||
    widgetId === null
  ) {
    return;
  }

  try {
    reset(widgetId);
  } catch {
    // Google can tear down Enterprise clients before React unmount cleanup runs.
  }
}
