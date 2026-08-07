import "dotenv/config";

import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { sealApplicantPayload } from "@/server/crypto/applicant-payload";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv } from "@/server/config/env";
import { createLookupV2Hash } from "@/server/crypto/lookup-hash";

const prisma = getPrismaClient();
const env = getServerEnv();
const runId = `${Date.now()}-${process.pid}`;
const electionSlug = `playwright-phase6-${runId}`;
const adminEmail = `playwright.phase6.${runId}@example.com`;
const adminPassword = "Playwright123!";
const applicantEmail = `phase6.applicant.${runId}@example.com`;
let previousDefaultElectionIds: string[] = [];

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
      },
    }),
    prisma.precinct.create({
      data: {
        electionId: election.id,
        pollingPlaceId: pollingPlace.id,
        precinctNumber: "2",
        sourceDataset: "playwright",
        sourceFeatureId: `free-${runId}`,
      },
    }),
  ]);
  const envelope = sealApplicantPayload(
    {
      firstName: "Eva",
      lastName: "Nováková",
      dateOfBirth: "2000-01-02",
      residenceAddress: "Park 1",
      phoneCountryCode: "+420",
      phoneNationalNumber: "777888999",
      phoneE164: "+420777888999",
      email: applicantEmail,
      pollingPlaceId: pollingPlace.id,
      precinctId: occupiedPrecinct.id,
      gdprConsent: true,
    },
    {
      keyHex: env.APPLICANT_ENCRYPTION_KEY_HEX,
      keyId: env.APPLICANT_ENCRYPTION_KEY_ID,
      version: 1,
    },
  );
  await prisma.application.create({
    data: {
      electionId: election.id,
      precinctId: occupiedPrecinct.id,
      encryptedPayload: envelope.ciphertext,
      encryptionVersion: envelope.version,
      encryptionKeyId: envelope.keyId,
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
  await bootstrapAdminUser({
    prisma,
    email: adminEmail,
    password: adminPassword,
  });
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
  expect(response.status()).toBe(403);
  expect(await response.body()).toHaveLength(0);
});

test("lists, opens, and releases an application", async ({
  page,
}) => {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(adminEmail);
  await page.getByLabel("Heslo").fill(adminPassword);
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15_000 });

  await page.goto("/admin/applications");
  await expect(
    page.getByRole("heading", { name: "Správa aplikací" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filtrovat" }).click();
  await expect(page.getByRole("link", { name: "Otevřít" })).toBeVisible();
  await page.getByRole("link", { name: "Otevřít" }).click();

  // The remote dev server may compile this dynamic route on its first request.
  // This asserts the user-visible contract without treating that cold compile as
  // a five-second product-performance requirement.
  await expect(page.getByText(applicantEmail)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Důvod uvolnění").fill("Uchazečka se omluvila.");
  await page.getByRole("button", { name: "Uvolnit rezervaci" }).click();
  await expect(page.getByText("Aplikace · uvolněná")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Uvolnit rezervaci" }),
  ).toHaveCount(0);

  await page.goto("/admin");
  const freeCard = page.getByText("Volné okrsky").locator("..");
  await expect(freeCard.getByText("2", { exact: true })).toBeVisible();
});

test("downloads authenticated CSV and XLSX exports without putting lookup PII in the URL", async ({
  page,
}) => {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(adminEmail);
  await page.getByLabel("Heslo").fill(adminPassword);
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/applications?status=RELEASED");
  const exportSection = page.getByRole("heading", { name: "Export aplikací" }).locator("..");
  await expect(page).not.toHaveURL(new RegExp(encodeURIComponent(applicantEmail)));

  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    exportSection.getByRole("button", { name: "Stáhnout export" }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^ovk-aplikace-\d{4}-\d{2}-\d{2}\.csv$/);
  expect((await csv.createReadStream())?.readable).toBe(true);
  const csvText = await readDownloadText(csv);
  expect(csvText).toContain(applicantEmail);
  expect(csvText).not.toContain("emailHash");

  await exportSection.getByLabel("Formát").selectOption("xlsx");
  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    exportSection.getByRole("button", { name: "Stáhnout export" }).click(),
  ]);
  expect(xlsx.suggestedFilename()).toMatch(/\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  const xlsxBytes = await xlsx.createReadStream().then(readStreamToBuffer);
  await workbook.xlsx.load(xlsxBytes.buffer as ArrayBuffer);
  expect(workbook.worksheets[0]?.getCell("T2").value).toBe(applicantEmail);
});

test("keeps export controls usable at the supported viewport widths", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(adminEmail);
  await page.getByLabel("Heslo").fill(adminPassword);
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/applications?status=RELEASED");
    const exportSection = page
      .getByRole("heading", { name: "Export aplikací" })
      .locator("..");
    await expect(exportSection.getByLabel("E-mail nebo telefon pro přesný export (nepovinné)")).toBeVisible();
    await expect(exportSection.getByLabel("Formát")).toBeVisible();
    await expect(exportSection.getByRole("button", { name: "Stáhnout export" })).toBeVisible();
    expect(await page.locator("body").evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
  }
});

async function readDownloadText(download: import("@playwright/test").Download): Promise<string> {
  const stream = await download.createReadStream();
  return (await readStreamToBuffer(stream)).toString("utf8");
}

async function readStreamToBuffer(stream: NodeJS.ReadableStream | null): Promise<Buffer> {
  if (!stream) throw new Error("Download stream is unavailable.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
