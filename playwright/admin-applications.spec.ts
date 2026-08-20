import "dotenv/config";

import { expect, test } from "@playwright/test";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv } from "@/server/config/env";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";
import { encode } from "next-auth/jwt";

const prisma = getPrismaClient();
const env = getServerEnv();
const runId = `${Date.now()}-${process.pid}`;
const electionSlug = `playwright-phase6-${runId}`;
const adminEmail = `playwright.phase6.${runId}@example.com`;
const adminPassword = "Playwright123!";
const applicantEmail = `phase6.applicant.${runId}@example.com`;
let previousDefaultElectionIds: string[] = [];
let applicationId = "";
let adminId = "";

async function signInAsFixture(page: import("@playwright/test").Page) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "AUTH_SECRET is required for authenticated browser fixtures.",
    );
  }
  const token = await encode({
    secret,
    token: { sub: adminId, role: "ADMIN" },
  });
  await page.context().addCookies(
    ["next-auth.session-token", "__Secure-next-auth.session-token"].map(
      (name) => ({
        name,
        value: token,
        url: "https://dev.example.org",
        httpOnly: true,
        secure: true,
        sameSite: "Lax" as const,
      }),
    ),
  );
}

async function cleanup() {
  await prisma.election.deleteMany({ where: { slug: electionSlug } });
  await prisma.adminUser.deleteMany({ where: { email: adminEmail } });
}

test.beforeAll(async () => {
  await cleanup();
  previousDefaultElectionIds = (
    await prisma.election.findMany({
      where: { isDefault: true },
      select: { id: true },
    })
  ).map((election) => election.id);
  await prisma.election.updateMany({ data: { isDefault: false } });
  const election = await prisma.election.create({
    data: {
      slug: electionSlug,
      name: "Playwright Phase 6",
      year: 2999,
      isDefault: true,
    },
  });
  const pollingPlace = await prisma.pollingPlace.create({
    data: {
      electionId: election.id,
      cityQuarterId: (
        await prisma.cityQuarter.create({
          data: {
            electionId: election.id,
            name: "Test",
            normalizedKey: "test",
          },
        })
      ).id,
      name: "ZŠ",
      address: `Park ${runId}`,
    },
  });
  const [occupiedPrecinct, freePrecinct] = await Promise.all([
    prisma.precinct.create({
      data: {
        electionId: election.id,
        pollingPlaceId: pollingPlace.id,
        precinctNumber: "1",
        sourceDataset: "playwright",
        sourceFeatureId: `occupied-${runId}`,
        sourcePayload: { voc: "26001" },
      },
    }),
    prisma.precinct.create({
      data: {
        electionId: election.id,
        pollingPlaceId: pollingPlace.id,
        precinctNumber: "2",
        sourceDataset: "playwright",
        sourceFeatureId: `free-${runId}`,
        sourcePayload: { voc: "26002" },
      },
    }),
  ]);
  const application = await prisma.application.create({
    data: {
      electionId: election.id,
      precinctId: occupiedPrecinct.id,
      encryptedPayload: "test-jwe-fixture",
      encryptionVersion: 2,
      encryptionKeyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      emailHash: createLookupV2Hash(
        "email",
        applicantEmail,
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      phoneHash: createLookupV2Hash(
        "phone",
        "+420777888999",
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      lookupHashVersion: 2,
    },
  });
  applicationId = application.id;
  const admin = await bootstrapAdminUser({
    prisma,
    email: adminEmail,
    password: adminPassword,
  });
  adminId = admin.id;
  expect(freePrecinct.id).toBeTruthy();
});

test.afterAll(async () => {
  await cleanup();
  await prisma.election.updateMany({
    where: { id: { in: previousDefaultElectionIds } },
    data: { isDefault: true },
  });
  await prisma.$disconnect();
});

test("refuses an anonymous export request without returning applicant data", async ({
  page,
}) => {
  const response = await page.request.post("/api/admin/applications/export", {
    form: { format: "csv" },
  });
  expect([403, 429]).toContain(response.status());
  expect(await response.text()).not.toContain(applicantEmail);
});

test("lists, opens, and releases an application", async ({ page }) => {
  await signInAsFixture(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15_000 });

  await page.getByRole("link", { name: "Vyhledat" }).click();
  await expect(page).toHaveURL(/\/admin\/search$/);
  await page.getByLabel("Číslo přihlášky").fill(applicationId);
  await page.getByRole("button", { name: "Vyhledat" }).click();
  await expect(page).toHaveURL(/\/admin\/search$/);
  await expect(page.getByRole("link", { name: "Otevřít" })).toBeVisible();
  await expect(page.locator("time").first()).toHaveText(
    /\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/,
  );
  await page.getByRole("link", { name: "Otevřít" }).click();
  await expect(page.getByRole("heading", { name: "Okrsek 1" })).toBeVisible();

  await page.goto("/admin/applications");
  await expect(
    page.getByRole("heading", { name: "Přehled přihlášek" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filtrovat" }).click();
  await expect(page.getByRole("link", { name: "Otevřít" })).toBeVisible();
  await page.getByRole("link", { name: "Otevřít" }).click();

  // The detail view intentionally keeps applicant PII encrypted and does not
  // render it. The detail's actionable contract is the reserved precinct and
  // its release control.
  await expect(page.getByRole("heading", { name: "Okrsek 1" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByLabel("Důvod uvolnění").fill("Uchazečka se omluvila.");
  await page.getByRole("button", { name: "Uvolnit rezervaci" }).click();
  await expect(page.getByText("Přihláška · uvolněná")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Uvolnit rezervaci" }),
  ).toHaveCount(0);

  await page.goto("/admin");
  const freeCard = page.getByText("Volné okrsky").locator("..");
  await expect(freeCard.getByText("2", { exact: true })).toBeVisible();
});

test("downloads an authenticated encrypted bundle without putting lookup PII in the URL", async ({
  page,
}) => {
  // Browser tests must not depend on the preceding release journey: each test
  // owns the lifecycle state it asserts.
  await prisma.application.updateMany({
    where: { election: { slug: electionSlug }, status: "ACTIVE" },
    data: { status: "RELEASED", releasedAt: new Date() },
  });
  await signInAsFixture(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/applications?status=RELEASED");
  const exportSection = page
    .getByRole("heading", { name: "Export přihlášek" })
    .locator("..");
  await expect(page).not.toHaveURL(
    new RegExp(encodeURIComponent(applicantEmail)),
  );

  const [bundle] = await Promise.all([
    page.waitForEvent("download"),
    exportSection
      .getByRole("button", { name: "Stáhnout šifrovaný balíček" })
      .click(),
  ]);
  expect(bundle.suggestedFilename()).toMatch(
    /^ovk-prihlasky-\d{4}-\d{2}-\d{2}\.ovkbundle\.json$/,
  );
  const bundleText = await readDownloadText(bundle);
  expect(bundleText).not.toContain(applicantEmail);
  expect(bundleText).not.toContain("emailHash");
  const payload = JSON.parse(bundleText) as {
    recordCount: number;
    applications: Array<{ jwe: string }>;
  };
  expect(payload.recordCount).toBe(0);
  expect(payload.applications).toEqual([]);
});

test("keeps export controls usable at the supported viewport widths", async ({
  page,
}) => {
  await signInAsFixture(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);

  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/applications?status=RELEASED");
    const exportSection = page
      .getByRole("heading", { name: "Export přihlášek" })
      .locator("..");
    await expect(
      exportSection.getByRole("button", { name: "Stáhnout šifrovaný balíček" }),
    ).toBeVisible();
    expect(
      await page
        .locator("body")
        .evaluate((body) => body.scrollWidth <= body.clientWidth),
    ).toBe(true);
  }
});

test("keeps non-registration admin controls full width on desktop", async ({
  page,
}) => {
  await prisma.application.update({
    where: { id: applicationId },
    data: {
      status: "ACTIVE",
      releasedAt: null,
      releasedByAdminId: null,
      releaseReason: null,
    },
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInAsFixture(page);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);

  for (const [path, formSelector] of [
    ["/admin/search", ".search-form"],
    ["/admin/users", ".admin-create-form"],
    [`/admin/applications/${applicationId}`, ".release-application-form"],
  ] as const) {
    await page.goto(path);
    const form = page.locator(formSelector);
    const input = form.locator('input:not([type="hidden"]), textarea').first();
    const [formBox, inputBox] = await Promise.all([
      form.boundingBox(),
      input.boundingBox(),
    ]);
    expect(formBox).not.toBeNull();
    expect(inputBox).not.toBeNull();
    expect(inputBox?.width).toBeGreaterThanOrEqual(formBox?.width ?? 0);
  }
});

async function readDownloadText(
  download: import("@playwright/test").Download,
): Promise<string> {
  const stream = await download.createReadStream();
  return (await readStreamToBuffer(stream)).toString("utf8");
}

async function readStreamToBuffer(
  stream: NodeJS.ReadableStream | null,
): Promise<Buffer> {
  if (!stream) throw new Error("Download stream is unavailable.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
