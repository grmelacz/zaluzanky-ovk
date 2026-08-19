import "dotenv/config";
import { expect, test } from "@playwright/test";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const suffix = `${Date.now()}-${process.pid}`;
const email = `playwright.import.${suffix}@example.com`;
const password = "Playwright123!";
const electionSlug = `playwright-import-${suffix}`;
let priorDefaults: string[] = [];

test.beforeAll(async () => {
  priorDefaults = (
    await prisma.election.findMany({
      where: { isDefault: true },
      select: { id: true },
    })
  ).map((row) => row.id);
  await prisma.election.updateMany({ data: { isDefault: false } });
  const election = await prisma.election.create({
    data: {
      slug: electionSlug,
      name: "Playwright import",
      year: 2999,
      isDefault: true,
    },
  });
  const admin = await bootstrapAdminUser({ prisma, email, password });
  await prisma.importRun.create({
    data: {
      electionId: election.id,
      sourceKey: "brno-arcgis-g_volebni_mistnosti_b",
      status: "CONFLICT",
      createdByAdminId: admin.id,
      summaryJson: {
        version: 2,
        fetchedRows: 1,
        createdPollingPlaces: 0,
        updatedPollingPlaces: 0,
        createdPrecincts: 0,
        updatedPrecincts: 0,
        unchangedPrecincts: 0,
        missingSourceFeatures: 0,
        conflicts: 1,
      },
      conflictReportJson: {
        version: 1,
        conflicts: [
          {
            kind: "ACTIVE_PRECINCT_CHANGED",
            precinctId: null,
            sourceFeatureId: "100",
            precinctNumber: "3005",
            changedFields: ["pollingPlaceAddress"],
          },
        ],
      },
    },
  });
});
test.afterAll(async () => {
  await prisma.election.deleteMany({ where: { slug: electionSlug } });
  await prisma.adminUser.deleteMany({ where: { email } });
  await prisma.election.updateMany({
    where: { id: { in: priorDefaults } },
    data: { isDefault: true },
  });
  await prisma.$disconnect();
});

test("shows the authorized import list and a seeded conflict report", async ({
  page,
}) => {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Heslo").fill(password);
  await page.getByRole("button", { name: "Přihlásit" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/imports");
  await expect(
    page.getByRole("heading", { name: "Import okrsků" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Otevřít" }).click();
  await expect(page).toHaveURL(/\/admin\/imports\//, { timeout: 15_000 });
  await expect(
    page.getByRole("heading", { name: "Vyžaduje kontrolu" }),
  ).toBeVisible();
  await expect(page.getByText("Okrsek 3005")).toBeVisible();
});
