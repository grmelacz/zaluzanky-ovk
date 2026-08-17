import { expect, test } from "@playwright/test";
import { bootstrapDatabase } from "@/server/bootstrap/bootstrap";
import { getPrismaClient } from "@/server/db/client";

const prisma = getPrismaClient();
const smokeElectionSlug = `playwright-smoke-${Date.now()}-${process.pid}`;
let previousDefaultElectionIds: string[] = [];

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
      slug: smokeElectionSlug,
      name: "Playwright smoke test",
      year: 2999,
      isDefault: true,
    },
    includeLocalFixtures: true,
  });
});

test.afterAll(async () => {
  await prisma.election.deleteMany({
    where: { slug: smokeElectionSlug },
  });
  await prisma.election.updateMany({
    where: { id: { in: previousDefaultElectionIds } },
    data: { isDefault: true },
  });
  await prisma.$disconnect();
});

test("public landing page renders the registration form and live availability", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /přidej se do okrskové volební komise/i })).toBeVisible();
  const municipalPartSelect = page.locator('select[name="municipalPartCode"]');
  const cityQuarterSelect = page.locator('select[name="cityQuarterId"]');
  const pollingPlaceSelect = page.locator('select[name="pollingPlaceId"]');
  const precinctSelect = page.locator('select[name="precinctId"]');
  const birthDateInput = page.locator('input[name="dateOfBirth"]');
  const phoneCountrySelect = page.locator('select[name="phoneCountryCode"]');
  const phoneNationalInput = page.locator('input[name="phoneNationalNumber"]');
  const addressInput = page.locator('input[name="residenceAddress"]');
  const birthDateField = page.locator('label:has(input[name="dateOfBirth"])');
  const emailField = page.locator('label:has(input[name="email"])');
  const emailInput = page.locator('input[name="email"]');
  const summaryCard = page.locator(".registration-summary-card");

  await expect(municipalPartSelect).toBeVisible();
  await expect(municipalPartSelect).toHaveValue("");
  await expect(cityQuarterSelect).toBeVisible();
  await expect(cityQuarterSelect).toHaveValue("");
  await expect(cityQuarterSelect).toBeDisabled();
  await expect(pollingPlaceSelect).toBeDisabled();
  await expect(precinctSelect).toBeDisabled();
  await expect(birthDateInput).toHaveAttribute("type", "text");
  await expect(phoneCountrySelect).toBeVisible();
  await expect(phoneNationalInput).toBeVisible();
  await expect(addressInput).toBeVisible();
  await expect(page.locator(".recaptcha-block")).toBeVisible();
  await expect(page.locator(".registration-form .field-hint")).toHaveCount(0);
  await expect(summaryCard).toHaveCSS("position", "sticky");

  const birthDateFieldBox = await birthDateField.boundingBox();
  const emailFieldBox = await emailField.boundingBox();
  const birthDateInputBox = await birthDateInput.boundingBox();
  const emailInputBox = await emailInput.boundingBox();

  expect(birthDateFieldBox).not.toBeNull();
  expect(emailFieldBox).not.toBeNull();
  expect(birthDateInputBox).not.toBeNull();
  expect(emailInputBox).not.toBeNull();

  expect(Math.abs((birthDateFieldBox?.height ?? 0) - (emailFieldBox?.height ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((birthDateInputBox?.y ?? 0) - (emailInputBox?.y ?? 0))).toBeLessThanOrEqual(1);

  const municipalPartOptions = page.locator('select[name="municipalPartCode"] option');
  await expect.poll(async () => await municipalPartOptions.count()).toBeGreaterThan(1);
  await municipalPartSelect.selectOption({ index: 1 });
  await expect(cityQuarterSelect).toBeEnabled();
  const cityQuarterOptions = page.locator('select[name="cityQuarterId"] option');
  await expect.poll(async () => await cityQuarterOptions.count()).toBeGreaterThan(1);
  await cityQuarterSelect.selectOption({ index: 1 });
  await expect(pollingPlaceSelect).toBeEnabled();
  const pollingPlaceOptions = page.locator('select[name="pollingPlaceId"] option');
  await expect.poll(async () => await pollingPlaceOptions.count()).toBeGreaterThan(1);
  const pollingPlaceCount = await pollingPlaceOptions.count();
  expect(pollingPlaceCount).toBeGreaterThan(0);

  const pollingPlaceValue = await pollingPlaceOptions.nth(1).getAttribute("value");
  await pollingPlaceSelect.selectOption(pollingPlaceValue ?? "");
  await expect(precinctSelect).toBeEnabled();

  const precinctOptions = page.locator('select[name="precinctId"] option');
  await expect.poll(async () => await precinctOptions.count()).toBeGreaterThan(0);

  const precinctCount = await precinctOptions.count();
  const precinctValue = await precinctOptions.nth(precinctCount > 2 ? 2 : 1).getAttribute("value");
  await precinctSelect.selectOption(precinctValue ?? "");

  await expect(page.getByTestId("selected-precinct-number")).not.toHaveText("");
  await expect(page.getByTestId("selected-precinct-address")).not.toHaveText("");

  await municipalPartSelect.selectOption({ index: 0 });
  await expect(cityQuarterSelect).toHaveValue("");
  await expect(cityQuarterSelect).toBeDisabled();
  await expect(pollingPlaceSelect).toHaveValue("");
  await expect(pollingPlaceSelect).toBeDisabled();
  await expect(precinctSelect).toHaveValue("");
  await expect(precinctSelect).toBeDisabled();
  await expect(page.getByTestId("selected-precinct-number")).toHaveCount(0);

  await addressInput.fill("Stránského 14");
  await expect(page.locator(".input-spinner")).toBeVisible();
  await expect(page.getByRole("button", { name: /Stránského 1282\/14/ })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Stránského 1282\/14/ }).click();
  await expect(addressInput).toHaveValue("Stránského 1282/14, 616 00, Žabovřesky, Brno");

  await addressInput.fill("Šárka 2");
  await expect(page.locator(".input-spinner")).toBeVisible();
  await expect(page.getByRole("button", { name: /Šárka 148\/2/ })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: /Šárka 148\/2/ }).click();
  await expect(addressInput).toHaveValue("Šárka 148/2, 623 00, Kohoutovice, Brno");

  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(birthDateInput).toHaveAttribute("data-invalid", "true");
  await expect(page.getByText("Zadej datum narození.")).toBeVisible();
  await emailInput.fill("not-an-email");
  await page.getByRole("button", { name: "Odeslat registraci" }).click();
  await expect(page.getByText("Zadej platnou e-mailovou adresu.")).toHaveCSS(
    "color",
    "rgb(237, 28, 36)",
  );

  await expect(page.getByRole("button", { name: "Odeslat registraci" })).toBeVisible();
});

test("public landing page fits a 375px wide viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/");

  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
    };
  });

  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  const addressInputBox = await page.locator('input[name="residenceAddress"]').boundingBox();
  expect(addressInputBox).not.toBeNull();
  expect(addressInputBox ? addressInputBox.x + addressInputBox.width : 0).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
  await expect(page.getByRole("heading", { name: /přidej se do okrskové volební komise/i })).toBeVisible();
});
