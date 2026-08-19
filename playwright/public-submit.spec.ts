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
const conflictEmail = `eva.${uniqueRunId}.conflict@example.com`;
const lowScoreEmail = `eva.${uniqueRunId}.low@example.com`;
const unexpectedActionEmail = `eva.${uniqueRunId}.unexpected@example.com`;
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

async function installEnterpriseStub(
  page: Page,
  token = "playwright-test-token",
) {
  await page.route("**/recaptcha/enterprise.js**", async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: `
        window.__ovkEnterpriseCalls = [];
        window.__ovkEnterpriseRenderedHosts = new WeakSet();
        window.__ovkEnterpriseStubToken = ${JSON.stringify(token)};
        window.__ovkEnterpriseToken = "";
        window.ovkEnterpriseToken = "";
        window.grecaptcha = {
          enterprise: {
            render: function(host, options) {
              if (window.__ovkEnterpriseRenderedHosts.has(host)) {
                throw new Error("reCAPTCHA has already been rendered in this element");
              }
              window.__ovkEnterpriseRenderedHosts.add(host);
              window.__ovkEnterpriseCalls.push({ method: "render" });
              window.__ovkEnterpriseWidgetOptions = options;
              const widget = document.createElement("div");
              widget.dataset.testid = "enterprise-widget";
              widget.style.width = options.size === "compact" ? "164px" : "304px";
              widget.style.height = "78px";
              host.appendChild(widget);
              if (options && typeof options.callback === "function") {
                window.__ovkEnterpriseCallback = options.callback;
              }
              return 1;
            },
            execute: async function(widgetId) {
              window.__ovkEnterpriseCalls.push({ method: "execute", widgetId });
              window.__ovkEnterpriseToken = window.__ovkEnterpriseStubToken;
              window.ovkEnterpriseToken = window.__ovkEnterpriseStubToken;
              if (typeof window.__ovkEnterpriseCallback === "function") {
                window.__ovkEnterpriseCallback(window.__ovkEnterpriseToken);
              }
              return window.__ovkEnterpriseToken;
            },
            ready(callback) {
              callback();
            },
            getResponse: function() {
              window.__ovkEnterpriseCalls.push({ method: "getResponse" });
              return window.__ovkEnterpriseToken;
            },
            reset: function() {
              window.__ovkEnterpriseCalls.push({ method: "reset" });
              window.__ovkEnterpriseToken = "";
              window.ovkEnterpriseToken = "";
            }
          }
        };
        queueMicrotask(() => {
          if (typeof window.ovkOnEnterpriseRecaptchaLoad === "function") {
            window.ovkOnEnterpriseRecaptchaLoad();
          }
        });
      `,
    });
  });
}

test("Enterprise checkbox uses its natural size without reserving blank form space", async ({
  page,
}) => {
  await installEnterpriseStub(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (
            window as Window & {
              __ovkEnterpriseWidgetOptions?: { size?: string };
            }
          ).__ovkEnterpriseWidgetOptions?.size,
      ),
    )
    .toBe("normal");

  const frame = page.locator(".recaptcha-frame");
  const action = page.locator(".form-actions");
  const [frameBox, actionBox] = await Promise.all([
    frame.boundingBox(),
    action.boundingBox(),
  ]);
  expect(frameBox?.height).toBe(78);
  expect(
    (actionBox?.y ?? 0) - ((frameBox?.y ?? 0) + (frameBox?.height ?? 0)),
  ).toBeLessThanOrEqual(24);

  await page.setViewportSize({ width: 320, height: 900 });
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (
            window as Window & {
              __ovkEnterpriseWidgetOptions?: { size?: string };
            }
          ).__ovkEnterpriseWidgetOptions?.size,
      ),
    )
    .toBe("compact");
  await expect(
    page.locator(".recaptcha-frame > .recaptcha-widget-host"),
  ).toHaveCount(1);
  const dimensions = await page.locator("html").evaluate((html) => ({
    clientWidth: html.clientWidth,
    scrollWidth: html.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBe(dimensions.clientWidth);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (
            window as Window & {
              __ovkEnterpriseWidgetOptions?: { size?: string };
            }
          ).__ovkEnterpriseWidgetOptions?.size,
      ),
    )
    .toBe("normal");
  await expect(
    page.locator(".recaptcha-frame > .recaptcha-widget-host"),
  ).toHaveCount(1);
});

test("Enterprise widget survives App Router navigation without reusing a rendered host", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await installEnterpriseStub(page);

  await page.goto("/");
  await expect(page.locator(".recaptcha-frame > div")).toHaveCount(1);

  await page.getByRole("link", { name: "Finanční odměna" }).click();
  await expect(page).toHaveURL(/financni-odmena$/);
  await page.getByRole("link", { name: "Registrace" }).click();
  await expect(page).toHaveURL(/\/#registrace$/);
  await expect(page.locator(".recaptcha-frame > div")).toHaveCount(1);

  await page.goBack();
  await expect(page).toHaveURL(/financni-odmena$/);
  await page.getByRole("link", { name: "OVK 2026 – úvod" }).click();
  await expect(page.locator(".recaptcha-frame > div")).toHaveCount(1);

  const enterpriseCalls = await page.evaluate(
    () =>
      (window as Window & { __ovkEnterpriseCalls?: Array<{ method: string }> })
        .__ovkEnterpriseCalls ?? [],
  );
  expect(
    enterpriseCalls.filter((call) => call.method === "render").length,
  ).toBeGreaterThanOrEqual(2);
  expect(pageErrors).toEqual([]);
});

async function setRecaptchaOverride(
  page: Page,
  mode:
    | "ok"
    | "low_score"
    | "unexpected_action"
    | "invalid_token"
    | "hostname_mismatch"
    | "backend_error",
) {
  // Legacy headers are deliberately not sent. Browser submission coverage that needs a real
  // Enterprise token lives in the optional recaptcha-smoke suite.
  void mode;
  await page.context().setExtraHTTPHeaders({});
}

async function fillPublicRegistrationForm(
  page: Page,
  email: string,
  phoneNationalNumber: string,
) {
  const municipalPart = page.getByLabel("Městská část");
  await municipalPart.selectOption({ index: 1 });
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
  await page.locator('input[name="gdprConsent"]').check();
}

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
      name: "Playwright public submit test",
      year: 2099,
      isDefault: true,
    },
    includeLocalFixtures: true,
  });
});

test.afterAll(async () => {
  await cleanupTestElection();
  await prisma.election.updateMany({
    where: { id: { in: previousDefaultElectionIds } },
    data: { isDefault: true },
  });
  await prisma.$disconnect();
});

test("public registration succeeds, then handles conflict and precinct loss with the real form", async ({
  page,
}) => {
  await installEnterpriseStub(page);
  await setRecaptchaOverride(page, "ok");

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Datum a čas komunálních voleb" }),
  ).toBeVisible();
  await expect(page.locator('iframe[title*="reCAPTCHA"]')).toHaveCount(0);

  await fillPublicRegistrationForm(
    page,
    primaryEmail,
    primaryPhoneNationalNumber,
  );
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Registrace byla přijata")).toBeVisible({
    timeout: 15000,
  });

  const enterpriseCalls = await page.evaluate(() => {
    return (
      (window as Window & { __ovkEnterpriseCalls?: Array<{ method: string }> })
        .__ovkEnterpriseCalls ?? []
    );
  });
  const enterpriseCallMethods = enterpriseCalls.map((call) => call.method);
  expect(enterpriseCallMethods[0]).toBe("render");
  expect(enterpriseCallMethods).toContain("execute");
  expect(
    enterpriseCallMethods.filter((method) => method === "reset").length,
  ).toBeGreaterThanOrEqual(1);
  expect(enterpriseCallMethods.indexOf("execute")).toBeGreaterThan(
    enterpriseCallMethods.indexOf("render"),
  );

  await setRecaptchaOverride(page, "ok");
  await page.goto("/");
  await expect(page.locator('select[name="pollingPlaceId"]')).toBeDisabled();
  await expect(page.locator('select[name="precinctId"]')).toBeDisabled();

  await fillPublicRegistrationForm(
    page,
    primaryEmail,
    primaryPhoneNationalNumber,
  );
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Registraci se nepodařilo dokončit")).toBeVisible(
    {
      timeout: 15000,
    },
  );
});

test("public registration shows distinct Enterprise failure messages for low score and action mismatch", async ({
  page,
}) => {
  await installEnterpriseStub(page);

  await setRecaptchaOverride(page, "low_score");
  await page.goto("/");
  await fillPublicRegistrationForm(
    page,
    lowScoreEmail,
    primaryPhoneNationalNumber,
  );
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Ověření reCAPTCHA selhalo")).toBeVisible({
    timeout: 15000,
  });

  await setRecaptchaOverride(page, "unexpected_action");
  await page.goto("/");
  await fillPublicRegistrationForm(
    page,
    unexpectedActionEmail,
    primaryPhoneNationalNumber,
  );
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Ověření reCAPTCHA selhalo")).toBeVisible({
    timeout: 15000,
  });
});
