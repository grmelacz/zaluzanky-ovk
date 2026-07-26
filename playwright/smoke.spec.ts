import { expect, test } from "@playwright/test";

test("public landing page renders the registration form and live availability", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { name: /vyber si obvod, okrsek/i }),
  ).toBeVisible();
  const districtSelect = page.locator('select[name="districtId"]');
  const precinctSelect = page.locator('select[name="precinctId"]');

  await expect(districtSelect).toBeVisible();
  await expect(precinctSelect).toBeVisible();

  const districtOptions = page.locator('select[name="districtId"] option');
  const districtCount = await districtOptions.count();
  expect(districtCount).toBeGreaterThan(1);

  const districtValue = await districtOptions.nth(1).getAttribute("value");
  await districtSelect.selectOption(districtValue ?? "");

  const precinctOptions = page.locator('select[name="precinctId"] option');
  await expect.poll(async () => await precinctOptions.count()).toBeGreaterThan(1);

  const precinctValue = await precinctOptions.nth(1).getAttribute("value");
  await precinctSelect.selectOption(precinctValue ?? "");

  await expect(page.getByTestId("selected-precinct-number")).not.toHaveText("");
  await expect(page.getByTestId("selected-precinct-address")).not.toHaveText("");
  await expect(page.getByRole("button", { name: "Zkontrolovat formulář" })).toBeVisible();
});
