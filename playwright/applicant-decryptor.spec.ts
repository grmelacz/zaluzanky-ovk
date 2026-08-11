import { expect, test } from "@playwright/test";

const artifact = `file://${process.cwd()}/tools/applicant-decryptor/dist/ovk-applicant-decryptor.html`;

test("offline decryptor renders from a self-contained artifact without network requests", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(artifact);
  await expect(page.getByRole("heading", { name: "OVK – lokální dešifrování přihlášek" })).toBeVisible();
  await expect(page.getByLabel("Balíček přihlášek")).toBeVisible();
  await expect(page.getByLabel("Soubor soukromého klíče")).toBeVisible();
  await expect(page.getByLabel("Heslo k soukromému klíči")).toBeVisible();
  expect(requests.filter((url) => !url.startsWith("file://"))).toEqual([]);
});
