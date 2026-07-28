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

test.describe("reCAPTCHA Enterprise smoke", () => {
  test.skip(!hasSmokeCredentials, "Enterprise smoke credentials are not configured on this host.");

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
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /vyber si volný obvod/i })).toBeVisible();
    await expect(page.getByTestId("selected-precinct-number")).toHaveText("1001");

    const checkboxFrame = page.frameLocator('iframe[title*="reCAPTCHA"]');
    await expect(checkboxFrame.locator("#recaptcha-anchor")).toBeVisible({ timeout: 30000 });
    await checkboxFrame.locator("#recaptcha-anchor").click();
    await expect.poll(
      async () => page.frames().some((frame) => frame.name().startsWith("c-")),
      {
        message: "Expected the Google challenge frame to be present",
        timeout: 30000,
      },
    ).toBeTruthy();

    const recaptchaChallengeFrame = page.frames().find((frame) => frame.name().startsWith("c-"));

    expect(recaptchaChallengeFrame, "Expected the Google challenge frame to be present").toBeDefined();
    await expect.poll(
      async () => recaptchaChallengeFrame!.locator("#recaptcha-token").inputValue(),
      {
        message: "Expected Google to populate the challenge token",
        timeout: 30000,
      },
    ).not.toBe("");

    const recaptchaToken = await recaptchaChallengeFrame!.locator("#recaptcha-token").inputValue();

    expect(recaptchaToken).toBeTruthy();

    await page.evaluate((token) => {
      window.__ovkEnterpriseToken = token;
      window.ovkEnterpriseToken = token;
    }, recaptchaToken);

    await fillPublicRegistrationForm(page, smokeEmail);
    await page.getByRole("button", { name: "Odeslat registraci" }).click({ force: true });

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
    expect(recaptchaScore ?? 0).toBeGreaterThanOrEqual(0.5);
  });
});
