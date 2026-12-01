import { expect, test } from "@playwright/test";

test("fresh install serves health, open registration, and guarded admin login", async ({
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
  await expect(page.locator(".registration-deadline")).toBeVisible();
  await expect(page.locator(".registration-form-card form")).toBeVisible();
  await expect(
    page.getByText("Registrace do okrskových volebních komisí byla uzavřena."),
  ).toHaveCount(0);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(
    page.getByRole("heading", { name: "Přihlášení do administrace" }),
  ).toBeVisible();
});
