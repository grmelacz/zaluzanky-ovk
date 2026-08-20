import "dotenv/config";

import { expect, test } from "@playwright/test";
import { bootstrapAdminUser } from "@/server/bootstrap/admin";
import { getPrismaClient } from "@/server/db/client";
import { encode } from "next-auth/jwt";

const prisma = getPrismaClient();
const runId = `${Date.now()}-${process.pid}`;
const fixtureEmail = `playwright.admin.${runId}@example.com`;
const fixturePassword = "Playwright123!";
let fixtureAdminId = "";
const createdAdminEmail = `playwright.created.${runId}@example.com`;
const staleActionCreatedAdminEmail = `playwright.stale-action.${runId}@example.com`;
const adminRedirectTimeoutMs = 15_000;

async function signInAsFixture(page: import("@playwright/test").Page) {
  const secret = process.env.AUTH_SECRET;
  if (!secret)
    throw new Error(
      "AUTH_SECRET is required for authenticated browser fixtures.",
    );
  const token = await encode({
    secret,
    token: { sub: fixtureAdminId, role: "ADMIN" },
  });
  await page.context().addCookies(
    ["next-auth.session-token", "__Secure-next-auth.session-token"].map(
      (name) => ({
        name,
        value: token,
        url: "https://dev.example.org",
        httpOnly: true,
        secure: true,
        sameSite: "Lax" as const,
      }),
    ),
  );
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/, { timeout: adminRedirectTimeoutMs });
}

async function cleanupFixture() {
  await prisma.adminUser.deleteMany({
    where: {
      email: {
        startsWith: `playwright.`,
      },
    },
  });
}

test.beforeEach(async () => {
  await cleanupFixture();
  const admin = await bootstrapAdminUser({
    prisma,
    email: fixtureEmail,
    password: fixturePassword,
  });
  fixtureAdminId = admin.id;
});

test.afterAll(async () => {
  await cleanupFixture();
  await prisma.$disconnect();
});

test.describe("admin login", () => {
  test("logs an admin into the protected admin interface", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(
      page.getByRole("heading", { name: /přihlášení do administrace/i }),
    ).toBeVisible();

    await expect(
      page.locator('iframe[src*="recaptcha/enterprise/anchor"]'),
    ).toBeVisible();
    await signInAsFixture(page);
    await expect(
      page.getByRole("heading", { name: /přehled obsazenosti okrsků/i }),
    ).toBeVisible();

    await page.goto("/admin/login");
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("keeps the login fields full width on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/admin/login");

    const emailField = page.getByLabel("E-mail");
    const passwordField = page.getByLabel("Heslo");
    const recaptchaBlock = page.locator(".login-form .recaptcha-block");
    const loginButton = page.getByRole("button", { name: "Přihlásit" });
    const loginForm = page.locator(".login-form");

    const [formBox, emailBox, passwordBox, recaptchaBox, buttonBox] =
      await Promise.all([
        loginForm.boundingBox(),
        emailField.boundingBox(),
        passwordField.boundingBox(),
        recaptchaBlock.boundingBox(),
        loginButton.boundingBox(),
      ]);

    expect(formBox).not.toBeNull();
    expect(emailBox).not.toBeNull();
    expect(passwordBox).not.toBeNull();
    expect(recaptchaBox).not.toBeNull();
    expect(buttonBox).not.toBeNull();

    expect(emailBox?.width).toBeGreaterThanOrEqual(formBox?.width ?? 0);
    expect(passwordBox?.width).toBeGreaterThanOrEqual(formBox?.width ?? 0);
    expect(buttonBox?.width).toBeGreaterThanOrEqual(formBox?.width ?? 0);
    expect(passwordBox?.y).toBeGreaterThan(emailBox?.y ?? 0);
    expect(recaptchaBox?.y).toBeGreaterThan(passwordBox?.y ?? 0);
    expect(buttonBox?.y).toBeGreaterThan(recaptchaBox?.y ?? 0);
  });

  test("shows the generic invalid-credentials message for bad credentials", async ({
    page,
  }) => {
    await page.goto("/admin/login");
    await page.getByLabel("E-mail").fill(fixtureEmail);
    await page.getByLabel("Heslo").fill("totally-wrong-password");
    await page.getByRole("button", { name: "Přihlásit" }).click();

    await expect(
      page.getByText("Neplatné přihlašovací údaje.").first(),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("allows a logged-in admin to create another admin account", async ({
    page,
  }) => {
    await signInAsFixture(page);
    await page.goto("/admin/users");
    await expect(
      page.getByRole("heading", { name: /správa admin účtů/i }),
    ).toBeVisible();

    await page.locator('input[name="email"]').fill(createdAdminEmail);
    await page.locator('input[name="password"]').fill("Created123!");
    await page.locator('input[name="confirmPassword"]').fill("Created123!");
    await page.getByRole("button", { name: "Vytvořit admina" }).click();

    await expect(
      page.getByRole("cell", { name: createdAdminEmail }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: fixtureEmail }).first(),
    ).toBeVisible();
  });

  test("rejects admin creation from a stale session after the admin is deactivated", async ({
    page,
  }) => {
    await signInAsFixture(page);
    await page.goto("/admin/users");
    await expect(
      page.getByRole("heading", { name: /správa admin účtů/i }),
    ).toBeVisible();

    await page
      .locator('input[name="email"]')
      .fill(staleActionCreatedAdminEmail);
    await page.locator('input[name="password"]').fill("Created123!");
    await page.locator('input[name="confirmPassword"]').fill("Created123!");

    await prisma.adminUser.update({
      where: {
        email: fixtureEmail,
      },
      data: {
        isActive: false,
      },
    });

    await page.getByRole("button", { name: "Vytvořit admina" }).click();

    await expect(
      page.getByText("Neplatné přihlašovací údaje.").first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: staleActionCreatedAdminEmail }),
    ).toHaveCount(0);
  });

  test("redirects a stale admin session away from protected admin routes", async ({
    page,
  }) => {
    await signInAsFixture(page);

    await prisma.adminUser.update({
      where: {
        email: fixtureEmail,
      },
      data: {
        isActive: false,
      },
    });

    await page.goto("/admin/users");

    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(
      page.getByRole("heading", { name: /přihlášení do administrace/i }),
    ).toBeVisible();
  });
});
