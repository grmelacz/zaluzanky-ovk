import "dotenv/config";

import { expect, test } from "@playwright/test";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { sealApplicantPayload } from "@/server/crypto/applicant-payload";
import { getPrismaClient } from "@/server/db/client";
import { getServerEnv } from "@/server/config/env";
import { createLookupHash } from "@/lib/crypto/lookups";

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
      emailHash: createLookupHash(
        applicantEmail,
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
      phoneHash: createLookupHash(
        "+420777888999",
        env.APPLICANT_LOOKUP_HMAC_KEY,
      ),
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

test("lists, exactly looks up, opens, and releases an application", async ({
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
  await page.getByLabel("Přesný e-mail nebo telefon").fill(applicantEmail);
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
