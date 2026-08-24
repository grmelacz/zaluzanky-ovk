import "dotenv/config";

import { expect, test, type Page } from "@playwright/test";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const electionSlug = `playwright-phase16-${Date.now()}-${process.pid}`;
const openBaseUrl = process.env.PHASE16_OPEN_BASE_URL ?? "/";
const closedBaseUrl = process.env.PHASE16_CLOSED_BASE_URL;
const liveBaseUrl = process.env.PHASE16_LIVE_BASE_URL;
let previousDefaultElectionIds: string[] = [];
let pollingPlaceId = "";
let occupiedPrecinctId = "";
let occupiedPrecinctLabel = "";
let freePrecinctId = "";
let fullyOccupiedPollingPlaceId = "";
let fullyOccupiedPrecinctId = "";

async function selectPollingPlace(
  page: Page,
  pollingPlaceId: string,
): Promise<void> {
  const municipalPartSelect = page.getByLabel("Městská část");
  for (const code of await municipalPartSelect
    .locator("option")
    .evaluateAll((options) =>
      options.map((option) => option.getAttribute("value") ?? ""),
    )) {
    if (!code) continue;
    await municipalPartSelect.selectOption(code);
    if (
      await page
        .locator('select[name="pollingPlaceId"]')
        .locator(`option[value="${pollingPlaceId}"]`)
        .count()
    ) {
      await page
        .locator('select[name="pollingPlaceId"]')
        .selectOption(pollingPlaceId);
      return;
    }
  }

  throw new Error(
    `Polling place ${pollingPlaceId} was not exposed in the hierarchy.`,
  );
}

test.beforeAll(async () => {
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
      name: "Phase 16 browser test",
      year: 2999,
      isDefault: true,
    },
    includeLocalFixtures: true,
  });

  const election = await prisma.election.findUniqueOrThrow({
    where: { slug: electionSlug },
    select: { id: true },
  });
  const pollingPlace = await prisma.pollingPlace.findFirst({
    where: { electionId: election.id },
    orderBy: { id: "asc" },
    include: {
      precincts: {
        orderBy: { precinctNumber: "asc" },
        take: 1,
      },
    },
  });
  const occupiedPrecinct = pollingPlace?.precincts[0];
  if (!pollingPlace || !occupiedPrecinct) {
    throw new Error("Phase 16 browser fixtures require a mapped precinct.");
  }
  const freePrecinct = await prisma.precinct.create({
    data: {
      electionId: election.id,
      pollingPlaceId: pollingPlace.id,
      precinctNumber: `${occupiedPrecinct.precinctNumber}-free`,
      sourceDataset: "playwright-phase16",
      sourceFeatureId: `free-${Date.now()}`,
      sourcePayload: { voc: occupiedPrecinct.precinctNumber },
    },
  });
  await prisma.application.create({
    data: {
      electionId: election.id,
      precinctId: occupiedPrecinct.id,
      status: "ACTIVE",
      encryptedPayload: "playwright-phase16-jwe",
      encryptionVersion: 2,
      encryptionKeyId: "playwright-phase16-k1",
      emailHash: `phase16-email-${Date.now()}`,
      phoneHash: `phase16-phone-${Date.now()}`,
    },
  });
  const fullyOccupiedPollingPlace = await prisma.pollingPlace.create({
    data: {
      electionId: election.id,
      cityQuarterId: pollingPlace.cityQuarterId,
      name: "Playwright Phase 16 — pouze obsazené",
      address: "Testovací 16",
    },
  });
  const fullyOccupiedPrecinct = await prisma.precinct.create({
    data: {
      electionId: election.id,
      pollingPlaceId: fullyOccupiedPollingPlace.id,
      precinctNumber: `${occupiedPrecinct.precinctNumber}-full`,
      sourceDataset: "playwright-phase16",
      sourceFeatureId: `full-${Date.now()}`,
      sourcePayload: { voc: occupiedPrecinct.precinctNumber },
    },
  });
  await prisma.application.create({
    data: {
      electionId: election.id,
      precinctId: fullyOccupiedPrecinct.id,
      status: "ACTIVE",
      encryptedPayload: "playwright-phase16-jwe-full",
      encryptionVersion: 2,
      encryptionKeyId: "playwright-phase16-k1",
      emailHash: `phase16-email-full-${Date.now()}`,
      phoneHash: `phase16-phone-full-${Date.now()}`,
    },
  });

  pollingPlaceId = pollingPlace.id;
  occupiedPrecinctId = occupiedPrecinct.id;
  occupiedPrecinctLabel = `${occupiedPrecinct.precinctNumber} (nelze vybrat, již obsazen)`;
  freePrecinctId = freePrecinct.id;
  fullyOccupiedPollingPlaceId = fullyOccupiedPollingPlace.id;
  fullyOccupiedPrecinctId = fullyOccupiedPrecinct.id;
});

test.afterAll(async () => {
  await prisma.election.deleteMany({ where: { slug: electionSlug } });
  await prisma.election.updateMany({
    where: { id: { in: previousDefaultElectionIds } },
    data: { isDefault: true },
  });
  await prisma.$disconnect();
});

test("shows the countdown and keeps occupied precincts visible but disabled", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    let nowMs = realNow();
    Object.defineProperty(window, "__phase16AdvanceTime", {
      configurable: true,
      value: (milliseconds: number) => {
        nowMs += milliseconds;
      },
    });
    Date.now = () => nowMs;
  });
  await page.goto(openBaseUrl);
  await expect(page.getByText(/^Do konce přihlašování zbývá: /)).toBeVisible();
  await expect(
    page.getByText("Přihlašování končí 7.9.2030 23:59"),
  ).toBeVisible();
  await expect(page.locator(".registration-deadline .eyebrow")).toHaveCSS(
    "font-size",
    "16px",
  );
  await expect(page.locator(".registration-deadline .eyebrow")).toHaveAttribute(
    "style",
    /font-size:\s*1rem/,
  );
  await page.waitForTimeout(1_100);
  await page.evaluate(() => {
    const targetCountdownMs = (1_440 + 2 * 60 + 12) * 60_000 + 30_000;
    window.__phase16AdvanceTime(
      Date.parse("2030-09-07T23:59:59.999+02:00") -
        Date.now() -
        targetCountdownMs,
    );
  });
  await expect(
    page.getByText("Do konce přihlašování zbývá: 1 den, 2 hodiny, 13 minut."),
  ).toBeVisible({ timeout: 5_000 });
  await selectPollingPlace(page, pollingPlaceId);

  const occupiedOption = page.locator(
    `select[name="precinctId"] option[value="${occupiedPrecinctId}"]`,
  );
  await expect(occupiedOption).toHaveText(occupiedPrecinctLabel);
  await expect(occupiedOption).toHaveAttribute("disabled", "");
  await expect(
    page.locator(`select[name="precinctId"] option[value="${freePrecinctId}"]`),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Odeslat registraci" }),
  ).toBeEnabled();
});

test("keeps a fully occupied hierarchy browseable while disabling submission", async ({
  page,
}) => {
  await page.goto(openBaseUrl);
  await selectPollingPlace(page, fullyOccupiedPollingPlaceId);
  await expect(
    page.locator(
      `select[name="precinctId"] option[value="${fullyOccupiedPrecinctId}"]`,
    ),
  ).toHaveAttribute("disabled", "");
  await expect(
    page.getByRole("button", { name: "Odeslat registraci" }),
  ).toBeDisabled();
});

test("renders the closed state on the server without the form or CAPTCHA", async ({
  page,
}) => {
  if (!closedBaseUrl) throw new Error("PHASE16_CLOSED_BASE_URL is required.");
  await page.goto(closedBaseUrl);
  await expect(
    page.getByText(
      "Registrace do okrskových volebních komisí byla uzavřena. Vaše přihlášky jsme odeslali na příslušné městské části.",
    ),
  ).toBeVisible();
  await expect(page.locator(".registration-deadline")).toHaveCount(0);
  await expect(page.locator(".registration-form")).toHaveCount(0);
  await expect(page.locator(".recaptcha-block")).toHaveCount(0);
});

test("closes an open form after injected browser time advances past the deadline", async ({
  page,
}) => {
  if (!liveBaseUrl) throw new Error("PHASE16_LIVE_BASE_URL is required.");
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    let nowMs = realNow();
    Object.defineProperty(window, "__phase16AdvanceTime", {
      configurable: true,
      value: (milliseconds: number) => {
        nowMs += milliseconds;
      },
    });
    Date.now = () => nowMs;
  });
  await page.goto(liveBaseUrl);
  await expect(page.locator(".registration-form")).toBeVisible();
  await page.waitForTimeout(1_100);
  await page.evaluate(() => {
    window.__phase16AdvanceTime(20 * 365 * 24 * 60 * 60_000);
  });
  await expect(
    page.getByText(
      "Registrace do okrskových volebních komisí byla uzavřena. Vaše přihlášky jsme odeslali na příslušné městské části.",
    ),
  ).toBeVisible({ timeout: 5_000 });
  await expect(page.locator(".registration-form")).toHaveCount(0);
  await expect(page.locator(".recaptcha-block")).toHaveCount(0);
});

declare global {
  interface Window {
    __phase16AdvanceTime(milliseconds: number): void;
  }
}
