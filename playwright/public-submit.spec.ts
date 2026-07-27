import "dotenv/config";

import { randomInt } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const electionSlug = "playwright-public-submit-test";
const uniqueRunId = `${Date.now()}-${process.pid}-${randomInt(1000, 9999)}`;
const primaryEmail = `eva.${uniqueRunId}@example.com`;
const primaryPhoneNationalNumber = `777 888 ${String(randomInt(100, 1000)).padStart(3, "0")}`;
const captchaEmail = `eva.${uniqueRunId}.captcha@example.com`;
const captchaPhoneNationalNumber = `777 888 ${String(randomInt(100, 1000)).padStart(3, "0")}`;

async function solveRecaptcha(page: Page) {
  const recaptchaFrame = page.frameLocator('iframe[title*="reCAPTCHA"]');
  await expect(recaptchaFrame.locator("#recaptcha-anchor")).toBeVisible();
  await recaptchaFrame.locator("#recaptcha-anchor").click();
  await page.evaluate(() => {
    const hook = (
      window as Window & { __ovkSetRecaptchaToken?: (token: string) => void }
    ).__ovkSetRecaptchaToken;
    hook?.("playwright-test-token");
  });
  await expect(page.getByTestId("recaptcha-token-state")).not.toHaveText("", {
    timeout: 5000,
  });
  await expect(page.locator('input[name="recaptchaToken"]')).toHaveValue("playwright-test-token");
}

async function fillPublicRegistrationForm(page: Page, email: string, phoneNationalNumber: string) {
  await page.getByLabel("Jméno").fill("Eva");
  await page.getByLabel("Příjmení").fill("Nováková");
  await page.getByLabel("Datum narození").fill("9. 10. 2008");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Adresa pobytu").fill("Brno, Janáčkovo náměstí 1");
  await page.getByLabel("Telefonní číslo").fill(phoneNationalNumber);
  await page.locator('input[name="gdprConsent"]').check();
}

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
      name: "Playwright public submit test",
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

test("public registration can submit with the real reCAPTCHA widget and handles conflict and captcha failures", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /vyber si volný obvod/i })).toBeVisible();
  await expect(page.getByTestId("recaptcha-widget")).toBeVisible();
  await expect(page.getByTestId("selected-precinct-number")).toHaveText("1001");

  await fillPublicRegistrationForm(page, primaryEmail, primaryPhoneNationalNumber);
  await solveRecaptcha(page);
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Registrace byla přijata")).toBeVisible({ timeout: 15000 });

  await page.goto("/");
  await expect(page.getByTestId("selected-precinct-number")).toHaveText("1002");
  await expect(page.locator('select[name="precinctId"] option')).toHaveCount(1);

  await fillPublicRegistrationForm(page, primaryEmail, primaryPhoneNationalNumber);
  await solveRecaptcha(page);
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Registraci se nepodařilo dokončit")).toBeVisible({
    timeout: 15000,
  });

  await page.goto("/");
  await fillPublicRegistrationForm(page, captchaEmail, captchaPhoneNationalNumber);
  await solveRecaptcha(page);
  await page.route("**/api/public/applications", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        code: "recaptcha_failed",
        message: "Ověření reCAPTCHA selhalo. Zkus to prosím znovu.",
      }),
    });
  });
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Ověření reCAPTCHA selhalo")).toBeVisible({ timeout: 15000 });
});
