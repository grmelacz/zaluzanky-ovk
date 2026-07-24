import { expect, test } from "@playwright/test";

test("public landing page renders contract baseline copy", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /ovk 2026 se překlápí/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Přihlásit se" })).toBeVisible();
});

test("admin login page exposes credentials form", async ({ page }) => {
  await page.goto("/admin/login");

  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByLabel("Heslo")).toBeVisible();
});
