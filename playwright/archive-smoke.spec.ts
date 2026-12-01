import { expect, test } from "@playwright/test";

test("historical install serves health, closed registration, and guarded admin login", async ({
  page,
  request,
}) => {
  const health = await request.get("/api/health");
  expect(health.ok()).toBe(true);
  await expect(health).toBeOK();

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Datum a čas komunálních voleb" }),
  ).toBeVisible();
  await expect(
    page.getByText("Registrace do okrskových volebních komisí byla uzavřena."),
  ).toBeVisible();
  await expect(
    page.locator('form[action="/api/public/applications"]'),
  ).toHaveCount(0);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(
    page.getByRole("heading", { name: "Přihlášení do administrace" }),
  ).toBeVisible();
});
