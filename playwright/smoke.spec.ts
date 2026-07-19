import { expect, test } from "@playwright/test";

test("public landing page renders scaffold content", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /registrace ovk postavená/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administrace" })).toBeVisible();
});

test("admin login page exposes credentials form", async ({ page }) => {
  await page.goto("/admin/login");

  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByLabel("Heslo")).toBeVisible();
});
