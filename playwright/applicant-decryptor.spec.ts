import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import { encryptApplicantPrivateJwk, generateApplicantKeyMaterial } from "@/server/crypto/applicant-keygen";

const artifact = `file://${process.cwd()}/tools/applicant-decryptor/dist/ovk-applicant-decryptor.html`;
const passphrase = "synthetic test passphrase";

type RecordBundle = {
  applicationId: string;
  createdAt: string;
  precinctId: string;
  pollingPlaceId: string;
  precinctNumber: string;
  pollingPlaceName: string;
  pollingPlaceAddress: string;
  cityQuarterName: string;
  encryptionKeyId: string;
  jwe: string;
};

async function createFixture() {
  const keyMaterial = await generateApplicantKeyMaterial();
  const encryptedPrivateKey = await encryptApplicantPrivateJwk(keyMaterial.privateJwk, passphrase, keyMaterial.keyId);
  const payload = {
    schemaVersion: 2 as const,
    firstName: "=Formula",
    lastName: "Testová",
    dateOfBirth: "1990-01-02",
    residenceAddress: "-Dangerous 1",
    phoneE164: "+420777123456",
    email: "synthetic@example.test",
    precinctId: "precinct-1",
    pollingPlaceId: "place-1",
    gdprConsent: true as const,
  };
  const jwe = await encryptApplicantPayload(payload, {
    keyId: keyMaterial.keyId,
    publicJwkB64url: Buffer.from(JSON.stringify(keyMaterial.publicJwk)).toString("base64url"),
  });
  const record: RecordBundle = {
    applicationId: "application-1", createdAt: "2026-08-13T10:00:00.000Z",
    precinctId: payload.precinctId, pollingPlaceId: payload.pollingPlaceId,
    precinctNumber: "101", pollingPlaceName: "Základní škola", pollingPlaceAddress: "Školní 1",
    cityQuarterName: "Královo Pole", encryptionKeyId: keyMaterial.keyId, jwe,
  };
  return {
    key: encryptedPrivateKey,
    bundle: { schemaVersion: 1, election: { id: "election-1", name: "Test", year: 2026 }, exportedAt: "2026-08-13T10:00:00.000Z", recordCount: 1, keyIds: [keyMaterial.keyId], applications: [record] },
  };
}

async function setValidInputs(page: Page, fixture: Awaited<ReturnType<typeof createFixture>>) {
  await page.getByLabel("Balíček přihlášek").setInputFiles({ name: "bundle.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(fixture.bundle)) });
  await page.getByLabel("Soubor soukromého klíče").setInputFiles({ name: "private.jwe", mimeType: "application/jose", buffer: Buffer.from(fixture.key) });
}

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

test("decrypts a valid bundle locally and formula-neutralizes applicant cells", async ({ page }) => {
  const fixture = await createFixture();
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto(artifact);
  await setValidInputs(page, fixture);
  await page.getByLabel("Heslo k soukromému klíči").fill(passphrase);
  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }).click(),
  ]);
  await expect(page.getByRole("status")).toContainText("XLSX", { timeout: 10_000 });
  expect(consoleErrors).toEqual([]);
  const workbook = new ExcelJS.Workbook();
  const downloadedPath = await xlsx!.path();
  expect(downloadedPath).not.toBeNull();
  // ExcelJS 4 exposes the pre-generic Node Buffer type while the current
  // Node declarations use Buffer<ArrayBuffer>; the bytes are unchanged.
  const xlsxBytes = Buffer.from(await readFile(downloadedPath!)) as unknown as Buffer;
  await workbook.xlsx.load(xlsxBytes as never);
  const sheet = workbook.getWorksheet("Přihlášky");
  expect(sheet?.getRow(1).values).toEqual([, "ID přihlášky", "Datum a čas registrace", "Jméno", "Příjmení", "Datum narození", "Adresa pobytu", "Telefon", "E-mail", "Číslo okrsku", "Volební místo", "Adresa volebního místa", "Městská část"]);
  expect(sheet?.getCell("C2").value).toBe("'=Formula");
  expect(sheet?.getCell("F2").value).toBe("'-Dangerous 1");
  await expect(page.getByRole("status")).toContainText("XLSX byl vytvořen");
});

test("rejects a bad passphrase and permits a correct retry without a download", async ({ page }) => {
  const fixture = await createFixture();
  await page.goto(artifact);
  await setValidInputs(page, fixture);
  await page.getByLabel("Heslo k soukromému klíči").fill("wrong passphrase");
  await page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }).click();
  await expect(page.getByRole("status")).toContainText("XLSX nebyl vytvořen");
  await page.getByLabel("Heslo k soukromému klíči").fill(passphrase);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }).click();
  await (await download).delete();
});

test("rejects tampered, mixed/unknown-key, association, and count-mismatched bundles", async ({ page }) => {
  const fixture = await createFixture();
  const mixedKey = await generateApplicantKeyMaterial();
  const mixedJwe = await encryptApplicantPayload({
    schemaVersion: 2, firstName: "Other", lastName: "Key", dateOfBirth: "1991-01-02",
    residenceAddress: "Synthetic 2", phoneE164: "+420777654321", email: "other@example.test",
    precinctId: "precinct-2", pollingPlaceId: "place-2", gdprConsent: true,
  }, { keyId: mixedKey.keyId, publicJwkB64url: Buffer.from(JSON.stringify(mixedKey.publicJwk)).toString("base64url") });
  const cases = [
    { ...fixture.bundle, applications: [{ ...fixture.bundle.applications[0]!, jwe: `${fixture.bundle.applications[0]!.jwe}x` }] },
    { ...fixture.bundle, recordCount: 2, applications: [{ ...fixture.bundle.applications[0]! }] },
    { ...fixture.bundle, keyIds: [fixture.bundle.applications[0]!.encryptionKeyId, mixedKey.keyId].sort(), recordCount: 2, applications: [fixture.bundle.applications[0]!, { ...fixture.bundle.applications[0]!, applicationId: "application-2", precinctId: "precinct-2", pollingPlaceId: "place-2", encryptionKeyId: mixedKey.keyId, jwe: mixedJwe }] },
    { ...fixture.bundle, keyIds: ["unknown-key"], applications: [{ ...fixture.bundle.applications[0]!, encryptionKeyId: "unknown-key" }] },
    { ...fixture.bundle, applications: [{ ...fixture.bundle.applications[0]!, precinctId: "wrong-precinct" }] },
  ];
  for (const bundle of cases) {
    await page.goto(artifact);
    await page.getByLabel("Balíček přihlášek").setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bundle)) });
    await page.getByLabel("Soubor soukromého klíče").setInputFiles({ name: "private.jwe", mimeType: "application/jose", buffer: Buffer.from(fixture.key) });
    await page.getByLabel("Heslo k soukromému klíči").fill(passphrase);
    await page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }).click();
    await expect(page.getByRole("status")).toContainText("XLSX nebyl vytvořen");
  }
});

test("remains usable at the 320px mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(artifact);
  await expect(page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" })).toBeVisible();
});
