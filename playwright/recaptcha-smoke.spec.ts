import "dotenv/config";

import { randomInt } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { getPrismaClient } from "@/server/db/client";
import { PUBLIC_REGISTRATION_RECAPTCHA_ACTION } from "@/lib/recaptcha/public-registration";

const hasSmokeCredentials = Boolean(
  process.env.RECAPTCHA_PROJECT_ID &&
    (process.env.RECAPTCHA_API_KEY || process.env.RECAPTCHA_SECRET_KEY),
);
const isSmokeAutomationEnabled = process.env.RECAPTCHA_SMOKE_E2E_ENABLED === "true";

const prisma = getPrismaClient();
const electionSlug = "playwright-recaptcha-smoke-test";
const uniqueRunId = `${Date.now()}-${process.pid}-${randomInt(1000, 9999)}`;
const smokeEmail = `eva.${uniqueRunId}@example.com`;
const smokePhoneNationalNumber = `777 888 ${String(randomInt(100, 1000)).padStart(3, "0")}`;

async function fillPublicRegistrationForm(page: Page, email: string) {
  await page.getByLabel("Jméno").fill("Eva");
  await page.getByLabel("Příjmení").fill("Nováková");
  await page.getByLabel("Datum narození").fill("9. 10. 2008");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Adresa pobytu").fill("Brno, Janáčkovo náměstí 1");
  await page.getByLabel("Telefonní číslo").fill(smokePhoneNationalNumber);
  await page.locator('input[name="gdprConsent"]').evaluate((element) => {
    (element as HTMLInputElement).click();
  });
}

async function solveEnterpriseCheckbox(page: Page) {
  const checkboxFrame = page.frameLocator('iframe[src*="/recaptcha/enterprise/anchor"]');
  const checkbox = checkboxFrame.locator("#recaptcha-anchor");

  await expect(checkbox).toBeVisible({ timeout: 15_000 });
  await checkbox.click();
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return (window.__ovkEnterpriseToken ?? "").trim().length;
      });
    })
    .toBeGreaterThan(0);
}

test.describe("reCAPTCHA Enterprise smoke", () => {
  test.skip(
    !hasSmokeCredentials || !isSmokeAutomationEnabled,
    "Enterprise smoke requires remote credentials plus RECAPTCHA_SMOKE_E2E_ENABLED=true with a Google testing checkbox key that returns No CAPTCHA.",
  );

  test.beforeAll(async () => {
    await prisma.emailOutbox.deleteMany({
      where: {
        templateKey: {
          in: [
            "public-registration-confirmation",
            "public-registration-admin-notification",
          ],
        },
      },
    });
    await prisma.auditLog.deleteMany({
      where: {
        action: {
          in: ["public_registration_created", "public_registration_rejected"],
        },
      },
    });
    await prisma.election.deleteMany({
      where: {
        slug: electionSlug,
      },
    });

    await bootstrapDatabase(prisma, {
      electionSeed: {
        slug: electionSlug,
        name: "Playwright reCAPTCHA smoke test",
        year: 2099,
        isDefault: true,
      },
      includeLocalFixtures: true,
    });
  });

  test.afterAll(async () => {
    await prisma.emailOutbox.deleteMany({
      where: {
        templateKey: {
          in: [
            "public-registration-confirmation",
            "public-registration-admin-notification",
          ],
        },
      },
    });
    await prisma.auditLog.deleteMany({
      where: {
        action: {
          in: ["public_registration_created", "public_registration_rejected"],
        },
      },
    });
    await prisma.election.deleteMany({
      where: {
        slug: electionSlug,
      },
    });
    await prisma.$disconnect();
  });

  test("submits the public form through real Google Enterprise verification", async ({ page }) => {
    const enterpriseScriptResponsePromise = page.waitForResponse((response) => {
      return response.url().includes("/recaptcha/enterprise.js") && response.ok();
    });

    await page.goto("/");
    await enterpriseScriptResponsePromise;
    await expect(page.getByRole("heading", { name: /vyber si volný obvod/i })).toBeVisible();
    await expect(page.getByTestId("selected-precinct-number")).not.toHaveText("");
    await page.waitForFunction(() => {
      return typeof window.grecaptcha?.enterprise?.execute === "function";
    });
    await expect
      .poll(async () => {
        return await page.evaluate(() => {
          return window.__ovkEnterpriseWidgetId ?? null;
        });
      })
      .not.toBeNull();

    await fillPublicRegistrationForm(page, smokeEmail);
    await solveEnterpriseCheckbox(page);

    const applicationRequestPromise = page.waitForRequest((request) => {
      return request.url().endsWith("/api/public/applications") && request.method() === "POST";
    });

    await page.getByRole("button", { name: "Odeslat registraci" }).click({ force: true });

    const applicationRequest = await applicationRequestPromise;
    const requestPayload = applicationRequest.postDataJSON() as { recaptchaToken?: string };

    expect(requestPayload.recaptchaToken).toEqual(expect.any(String));
    expect(requestPayload.recaptchaToken?.trim().length ?? 0).toBeGreaterThan(0);

    await expect(page.getByText("Registrace byla přijata")).toBeVisible({ timeout: 30000 });

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "public_registration_created",
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      recaptchaAction: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
      recaptchaScore: expect.any(Number),
    });

    const recaptchaScore = (auditLog?.payloadJson as { recaptchaScore?: number } | undefined)
      ?.recaptchaScore;
    expect(recaptchaScore).toBe(1);
  });
});
