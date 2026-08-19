import { describe, expect, it } from "vitest";
import { replaceRecaptchaWidgetHost } from "@/components/recaptcha-enterprise";

describe("reCAPTCHA widget host", () => {
  it("replaces content only with a locally created widget host", () => {
    const callerProvidedNode = { source: "caller" } as unknown as Node;
    const locallyCreatedHost = { className: "" } as HTMLDivElement;
    let replacement: Node | undefined;
    const container = {
      replaceChildren: (...nodes: Node[]) => {
        replacement = nodes[0];
      },
    };

    const result = replaceRecaptchaWidgetHost(
      container as Pick<HTMLElement, "replaceChildren">,
      (tagName) => {
        expect(tagName).toBe("div");
        return locallyCreatedHost;
      },
    );

    expect(result).toBe(locallyCreatedHost);
    expect(replacement).toBe(locallyCreatedHost);
    expect(replacement).not.toBe(callerProvidedNode);
    expect(locallyCreatedHost.className).toBe("recaptcha-widget-host");
  });
});
