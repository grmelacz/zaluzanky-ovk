import "dotenv/config";

import { randomInt } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { getPrismaClient } from "@/server/db/client";
import { PUBLIC_REGISTRATION_RECAPTCHA_ACTION } from "@/lib/recaptcha/public-registration";
import {
  PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
  PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
  emailOutboxPayloadSchema,
} from "@/server/email/outbox-payload";

const hasSmokeCredentials = Boolean(
  process.env.RECAPTCHA_PROJECT_ID &&
  (process.env.RECAPTCHA_API_KEY || process.env.RECAPTCHA_SECRET_KEY),
);
const isSmokeAutomationEnabled =
  process.env.RECAPTCHA_SMOKE_E2E_ENABLED === "true";

const prisma = getPrismaClient();
const uniqueRunId = `${Date.now()}-${process.pid}-${randomInt(1000, 9999)}`;
const electionSlug = `playwright-recaptcha-smoke-${uniqueRunId}`;
const smokeEmail = `eva.${uniqueRunId}@example.com`;
const smokePhoneNationalNumber = `777 888 ${String(randomInt(100, 1000)).padStart(3, "0")}`;
const missingPrecinctPhoneNationalNumber = `776 777 ${String(randomInt(100, 1000)).padStart(3, "0")}`;
const smokeAdminEmail = `recaptcha.smoke.${uniqueRunId}@example.com`;
const smokeAdminPassword = "RecaptchaSmoke123!";
let previousDefaultElectionIds: string[] = [];

async function cleanupTestElection() {
  const election = await prisma.election.findUnique({
    where: { slug: electionSlug },
    select: {
      id: true,
      applications: { select: { id: true } },
    },
  });

  if (!election) {
    return;
  }

  const applicationIds = election.applications.map(
    (application) => application.id,
  );
  await prisma.$transaction([
    prisma.emailOutbox.deleteMany({
      where: { applicationId: { in: applicationIds } },
    }),
    prisma.auditLog.deleteMany({
      where: {
        entityType: "Application",
        entityId: { in: applicationIds },
      },
    }),
    prisma.election.delete({ where: { id: election.id } }),
  ]);
}

async function fillPublicRegistrationForm(
  page: Page,
  email: string,
  phoneNationalNumber = smokePhoneNationalNumber,
) {
  await page.getByLabel("Městská část").selectOption({ index: 1 });
  await page
    .locator('select[name="pollingPlaceId"]')
    .selectOption({ index: 1 });
  await page.locator('select[name="precinctId"]').selectOption({ index: 1 });
  await page.getByLabel("Jméno").fill("Eva");
  await page.getByLabel("Příjmení").fill("Nováková");
  await page.getByLabel("Datum narození").fill("9. 10. 2008");
  await page.getByLabel("E-mail").fill(email);
  await page
    .getByLabel("Trvalé bydliště (dle dokladů)")
    .fill("Brno, Janáčkovo náměstí 1");
  await page.getByLabel("Telefonní číslo").fill(phoneNationalNumber);
  await page.locator('input[name="gdprConsent"]').evaluate((element) => {
    (element as HTMLInputElement).click();
  });
}

async function solveEnterpriseCheckbox(page: Page) {
  const checkboxFrame = page.frameLocator(
    'iframe[src*="/recaptcha/enterprise/anchor"]',
  );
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
    await cleanupTestElection();
    previousDefaultElectionIds = (
      await prisma.election.findMany({
        where: { isDefault: true },
        select: { id: true },
      })
    ).map((election) => election.id);
    await prisma.election.updateMany({ data: { isDefault: false } });

    await bootstrapDatabase(prisma, {
      electionSeed: {
        slug: electionSlug,
        name: "Playwright reCAPTCHA smoke test",
        year: 2099,
        isDefault: true,
      },
      includeLocalFixtures: true,
    });
    await bootstrapAdminUser({
      prisma,
      email: smokeAdminEmail,
      password: smokeAdminPassword,
    });
  });

  test.afterAll(async () => {
    await cleanupTestElection();
    await prisma.election.updateMany({
      where: { id: { in: previousDefaultElectionIds } },
      data: { isDefault: true },
    });
    await prisma.adminUser.deleteMany({ where: { email: smokeAdminEmail } });
    await prisma.$disconnect();
  });

  test("submits the public form through real Google Enterprise verification", async ({
    page,
  }) => {
    const enterpriseScriptResponsePromise = page.waitForResponse((response) => {
      return (
        response.url().includes("/recaptcha/enterprise.js") && response.ok()
      );
    });

    await page.goto("/");
    await enterpriseScriptResponsePromise;
    await expect(
      page.getByRole("heading", { name: "Datum a čas komunálních voleb" }),
    ).toBeVisible();
    await expect(page.locator('select[name="pollingPlaceId"]')).toBeDisabled();
    await expect(page.locator('select[name="precinctId"]')).toBeDisabled();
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
    const activeAdminEmails = (
      await prisma.adminUser.findMany({
        where: { isActive: true },
        select: { email: true },
      })
    )
      .map((admin) => admin.email)
      .sort();

    const applicationRequestPromise = page.waitForRequest((request) => {
      return (
        request.url().endsWith("/api/public/applications") &&
        request.method() === "POST"
      );
    });

    await page
      .getByRole("button", { name: "Odeslat registraci" })
      .click({ force: true });

    const applicationRequest = await applicationRequestPromise;
    const requestPayload = applicationRequest.postDataJSON() as {
      recaptchaToken?: string;
    };

    expect(requestPayload.recaptchaToken).toEqual(expect.any(String));
    expect(requestPayload.recaptchaToken?.trim().length ?? 0).toBeGreaterThan(
      0,
    );

    await expect(
      page
        .getByRole("status")
        .getByText("Děkujeme za registraci. Potvrzení posíláme emailem."),
    ).toBeVisible({ timeout: 30_000 });

    const application = await prisma.application.findFirst({
      where: { election: { slug: electionSlug } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    expect(application).not.toBeNull();
    if (!application) {
      throw new Error("reCAPTCHA smoke application is missing.");
    }

    const outboxRows = await prisma.emailOutbox.findMany({
      where: { applicationId: application.id },
      select: { templateKey: true, payloadJson: true },
    });
    expect(outboxRows.map((row) => row.templateKey).sort()).toEqual(
      [
        PUBLIC_REGISTRATION_CONFIRMATION_TEMPLATE_KEY,
        ...activeAdminEmails.map(
          () => PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
        ),
      ].sort(),
    );
    expect(
      outboxRows
        .filter(
          (row) =>
            row.templateKey ===
            PUBLIC_REGISTRATION_ADMIN_NOTIFICATION_TEMPLATE_KEY,
        )
        .map((row) => emailOutboxPayloadSchema.parse(row.payloadJson))
        .map((payload) => payload.to)
        .sort(),
    ).toEqual(activeAdminEmails);

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        action: "public_registration_created",
        entityType: "Application",
        entityId: application.id,
      },
      select: {
        payloadJson: true,
      },
    });

    expect(auditLog?.payloadJson).toMatchObject({
      recaptchaAction: PUBLIC_REGISTRATION_RECAPTCHA_ACTION,
      recaptchaScore: expect.any(Number),
    });

    const recaptchaScore = (
      auditLog?.payloadJson as { recaptchaScore?: number } | undefined
    )?.recaptchaScore;
    expect(recaptchaScore).toBe(1);
  });

  test("accepts a solved public token but never reserves a nonexistent precinct", async ({
    page,
  }) => {
    await page.goto("/");
    await fillPublicRegistrationForm(
      page,
      `missing.precinct.${uniqueRunId}@example.com`,
      missingPrecinctPhoneNationalNumber,
    );
    await solveEnterpriseCheckbox(page);

    const response = await page.evaluate(async () => {
      const value = (name: string) => {
        const element = document.querySelector(`[name="${name}"]`) as
          HTMLInputElement | HTMLSelectElement | null;
        return element?.value ?? "";
      };
      const result = await fetch("/api/public/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: value("firstName"),
          lastName: value("lastName"),
          dateOfBirth: value("dateOfBirth"),
          residenceAddress: value("residenceAddress"),
          phoneCountryCode: value("phoneCountryCode"),
          phoneNationalNumber: value("phoneNationalNumber"),
          email: value("email"),
          pollingPlaceId: value("pollingPlaceId"),
          precinctId: "cmf1234567890123456789012",
          gdprConsent: true,
          recaptchaToken: window.__ovkEnterpriseToken,
        }),
      });
      return { status: result.status, body: await result.json() };
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: "registration_conflict" });
    expect(
      await prisma.application.count({
        where: { election: { slug: electionSlug } },
      }),
    ).toBe(1);
  });

  test("logs an admin in through real Google Enterprise verification", async ({
    page,
  }) => {
    await page.goto("/admin/login");
    await expect(
      page.getByRole("heading", { name: /přihlášení do administrace/i }),
    ).toBeVisible();
    await page.getByLabel("E-mail").fill(smokeAdminEmail);
    await page.getByLabel("Heslo").fill(smokeAdminPassword);
    await solveEnterpriseCheckbox(page);

    await page.getByRole("button", { name: "Přihlásit" }).click();

    await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: /přehled obsazenosti okrsků/i }),
    ).toBeVisible();
  });
});
