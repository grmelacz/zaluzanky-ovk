import { createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { encryptApplicantPayload } from "@/server/crypto/applicant-jwe";
import {
  encryptApplicantPrivateJwk,
  generateApplicantKeyMaterial,
} from "@/server/crypto/applicant-keygen";

const artifact = `file://${process.cwd()}/tools/applicant-decryptor/dist/ovk-applicant-decryptor.html`;
const artifactDirectory = `${process.cwd()}/tools/applicant-decryptor/dist`;
const passphrase = "synthetic test passphrase";

type RecordBundle = {
  applicationId: string;
  createdAt: string;
  precinctId: string;
  pollingPlaceId: string;
  precinctNumber: string;
  pollingPlaceName: string;
  pollingPlaceAddress: string;
  municipalPartName: string;
  encryptionKeyId: string;
  jwe: string;
};

async function createFixture() {
  const keyMaterial = await generateApplicantKeyMaterial();
  const encryptedPrivateKey = await encryptApplicantPrivateJwk(
    keyMaterial.privateJwk,
    passphrase,
    keyMaterial.keyId,
  );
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
    publicJwkB64url: Buffer.from(
      JSON.stringify(keyMaterial.publicJwk),
    ).toString("base64url"),
  });
  const record: RecordBundle = {
    applicationId: "application-1",
    createdAt: "2026-08-13T10:00:00.000Z",
    precinctId: payload.precinctId,
    pollingPlaceId: payload.pollingPlaceId,
    precinctNumber: "101",
    pollingPlaceName: "Základní škola",
    pollingPlaceAddress: "Školní 1",
    municipalPartName: "Brno-Královo Pole",
    encryptionKeyId: keyMaterial.keyId,
    jwe,
  };
  return {
    key: encryptedPrivateKey,
    publicJwk: keyMaterial.publicJwk,
    bundle: {
      schemaVersion: 2,
      election: { id: "election-1", name: "Test", year: 2026 },
      exportedAt: "2026-08-13T10:00:00.000Z",
      recordCount: 1,
      keyIds: [keyMaterial.keyId],
      applications: [record],
    },
  };
}

async function setValidInputs(
  page: Page,
  fixture: Awaited<ReturnType<typeof createFixture>>,
) {
  await page.locator("#bundle").setInputFiles({
    name: "bundle.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture.bundle)),
  });
  await page.locator("#private-key").setInputFiles({
    name: "private.jwe",
    mimeType: "application/jose",
    buffer: Buffer.from(fixture.key),
  });
}

test("offline decryptor renders from a self-contained artifact without network requests", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(artifact);
  await expect(
    page.getByRole("heading", { name: "OVK – lokální dešifrování přihlášek" }),
  ).toBeVisible();
  await expect(page.locator("#bundle")).toBeVisible();
  await expect(page.locator("#private-key")).toBeVisible();
  await expect(page.locator("#passphrase")).toBeVisible();
  expect(requests.filter((url) => !url.startsWith("file://"))).toEqual([]);
});

test("build leaves only the single distributable HTML file", async () => {
  await expect(readdir(artifactDirectory)).resolves.toEqual([
    "ovk-applicant-decryptor.html",
  ]);
});

test("decrypts a valid bundle locally and formula-neutralizes applicant cells", async ({
  page,
}) => {
  const fixture = await createFixture();
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto(artifact);
  await setValidInputs(page, fixture);
  await page.locator("#passphrase").fill(passphrase);
  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }).click(),
  ]);
  await expect(page.locator("#status")).toContainText("XLSX", {
    timeout: 10_000,
  });
  expect(consoleErrors).toEqual([]);
  const workbook = new ExcelJS.Workbook();
  const downloadedPath = await xlsx!.path();
  expect(downloadedPath).not.toBeNull();
  // ExcelJS 4 exposes the pre-generic Node Buffer type while the current
  // Node declarations use Buffer<ArrayBuffer>; the bytes are unchanged.
  const xlsxBytes = Buffer.from(
    await readFile(downloadedPath!),
  ) as unknown as Buffer;
  await workbook.xlsx.load(xlsxBytes as never);
  const sheet = workbook.getWorksheet("Přihlášky");
  expect(sheet?.getRow(1).values).toEqual([
    ,
    "Číslo okrsku",
    "Jméno",
    "Příjmení",
    "Datum narození",
    "Adresa – trvalé bydliště",
    "Adresa – doručovací",
    "Telefon",
    "E-mail",
    "ID přihlášky",
    "Datum a čas registrace",
    "Volební místo",
    "Adresa volebního místa",
    "Městská část",
  ]);
  expect(sheet?.getCell("B2").value).toBe("'=Formula");
  expect(sheet?.getCell("D2").value).toBe("02.01.1990");
  expect(sheet?.getCell("E2").value).toBe("'-Dangerous 1");
  expect(sheet?.getCell("F2").value).toBe("");
  await expect(page.locator("#status")).toContainText("XLSX byl vytvořen");
});

test("rejects a bad passphrase and permits a correct retry without a download", async ({
  page,
}) => {
  const fixture = await createFixture();
  await page.goto(artifact);
  await setValidInputs(page, fixture);
  await page.locator("#passphrase").fill("wrong passphrase");
  await page
    .getByRole("button", { name: "Dešifrovat a stáhnout XLSX" })
    .click();
  await expect(page.locator("#status")).toContainText("XLSX nebyl vytvořen");
  await page.locator("#passphrase").fill(passphrase);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Dešifrovat a stáhnout XLSX" })
    .click();
  await (await download).delete();
});

test("rejects tampered, mixed/unknown-key, association, and count-mismatched bundles", async ({
  page,
}) => {
  const fixture = await createFixture();
  const mixedKey = await generateApplicantKeyMaterial();
  const mixedJwe = await encryptApplicantPayload(
    {
      schemaVersion: 2,
      firstName: "Other",
      lastName: "Key",
      dateOfBirth: "1991-01-02",
      residenceAddress: "Synthetic 2",
      phoneE164: "+420777654321",
      email: "other@example.test",
      precinctId: "precinct-2",
      pollingPlaceId: "place-2",
      gdprConsent: true,
    },
    {
      keyId: mixedKey.keyId,
      publicJwkB64url: Buffer.from(JSON.stringify(mixedKey.publicJwk)).toString(
        "base64url",
      ),
    },
  );
  const cases = [
    {
      ...fixture.bundle,
      applications: [
        {
          ...fixture.bundle.applications[0]!,
          jwe: `${fixture.bundle.applications[0]!.jwe}x`,
        },
      ],
    },
    {
      ...fixture.bundle,
      recordCount: 2,
      applications: [{ ...fixture.bundle.applications[0]! }],
    },
    {
      ...fixture.bundle,
      keyIds: [
        fixture.bundle.applications[0]!.encryptionKeyId,
        mixedKey.keyId,
      ].sort(),
      recordCount: 2,
      applications: [
        fixture.bundle.applications[0]!,
        {
          ...fixture.bundle.applications[0]!,
          applicationId: "application-2",
          precinctId: "precinct-2",
          pollingPlaceId: "place-2",
          encryptionKeyId: mixedKey.keyId,
          jwe: mixedJwe,
        },
      ],
    },
    {
      ...fixture.bundle,
      keyIds: ["unknown-key"],
      applications: [
        { ...fixture.bundle.applications[0]!, encryptionKeyId: "unknown-key" },
      ],
    },
    {
      ...fixture.bundle,
      applications: [
        { ...fixture.bundle.applications[0]!, precinctId: "wrong-precinct" },
      ],
    },
  ];
  for (const bundle of cases) {
    await page.goto(artifact);
    await page.locator("#bundle").setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(bundle)),
    });
    await page.locator("#private-key").setInputFiles({
      name: "private.jwe",
      mimeType: "application/jose",
      buffer: Buffer.from(fixture.key),
    });
    await page.locator("#passphrase").fill(passphrase);
    await page
      .getByRole("button", { name: "Dešifrovat a stáhnout XLSX" })
      .click();
    await expect(page.locator("#status")).toContainText("XLSX nebyl vytvořen");
  }
});

test("remains usable at the 320px mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(artifact);
  await expect(
    page.getByRole("button", { name: "Dešifrovat a stáhnout XLSX" }),
  ).toBeVisible();
});

test("creates an applicant rotation result locally without plaintext", async ({
  page,
}) => {
  const fixture = await createFixture();
  const target = await generateApplicantKeyMaterial();
  const request = {
    schemaVersion: 1,
    operationId: "cme8s50j90000j878achqa7ms",
    kind: "APPLICANT_JWE",
    electionId: "election-1",
    createdAt: "2026-08-15T00:00:00.000Z",
    expiresAt: "2026-08-16T00:00:00.000Z",
    nonce: "a".repeat(43),
    sourceEncryptionKeyId: fixture.bundle.applications[0]!.encryptionKeyId,
    targetEncryptionKeyId: target.keyId,
    recordCount: 1,
    records: [
      {
        applicationId: "application-1",
        precinctId: "precinct-1",
        pollingPlaceId: "place-1",
        encryptionKeyId: fixture.bundle.applications[0]!.encryptionKeyId,
        jwe: fixture.bundle.applications[0]!.jwe,
        fingerprint: "b".repeat(64),
      },
    ],
  };
  await page.goto(artifact);
  await page.locator("#rotation-request").setInputFiles({
    name: "request.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(request)),
  });
  await page.locator("#rotation-private-key").setInputFiles({
    name: "private.jwe",
    mimeType: "application/jose",
    buffer: Buffer.from(fixture.key),
  });
  await page.locator("#rotation-passphrase").fill(passphrase);
  await page
    .locator("#rotation-target-jwk")
    .fill(Buffer.from(JSON.stringify(target.publicJwk)).toString("base64url"));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Vytvořit výsledek rotace" }).click();
  const output = JSON.parse(
    await readFile(await (await download).path()!, "utf8"),
  );
  expect(output).toMatchObject({
    kind: "APPLICANT_JWE",
    targetEncryptionKeyId: target.keyId,
    recordCount: 1,
  });
  expect(output.records[0].jwe).not.toContain("synthetic@example.test");
  expect(JSON.stringify(output)).not.toContain(passphrase);
});

test("creates a lookup rotation result locally with the fixed HMAC contract", async ({
  page,
}) => {
  const fixture = await createFixture();
  const lookupKey = Buffer.alloc(32, 7).toString("base64url");
  const request = {
    schemaVersion: 1,
    operationId: "cme8s50j90000j878achqa7ms",
    kind: "LOOKUP_HMAC",
    electionId: "election-1",
    createdAt: "2026-08-15T00:00:00.000Z",
    expiresAt: "2026-08-16T00:00:00.000Z",
    nonce: "a".repeat(43),
    sourceLookupHashVersion: 1,
    targetLookupHashVersion: 2,
    recordCount: 1,
    records: [
      {
        applicationId: "application-1",
        precinctId: "precinct-1",
        pollingPlaceId: "place-1",
        encryptionKeyId: fixture.bundle.applications[0]!.encryptionKeyId,
        jwe: fixture.bundle.applications[0]!.jwe,
        fingerprint: "b".repeat(64),
      },
    ],
  };
  await page.goto(artifact);
  await page.locator("#rotation-request").setInputFiles({
    name: "request.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(request)),
  });
  await page.locator("#rotation-private-key").setInputFiles({
    name: "private.jwe",
    mimeType: "application/jose",
    buffer: Buffer.from(fixture.key),
  });
  await page.locator("#rotation-passphrase").fill(passphrase);
  await page.locator("#rotation-lookup-key").fill(lookupKey);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Vytvořit výsledek rotace" }).click();
  const output = JSON.parse(
    await readFile(await (await download).path()!, "utf8"),
  );
  const expectedEmail = createHmac(
    "sha256",
    Buffer.from(lookupKey, "base64url"),
  )
    .update("ovk-lookup-hmac-v1\0email\0synthetic@example.test", "utf8")
    .digest("hex");
  expect(output.records[0]).toEqual({
    applicationId: "application-1",
    emailHash: expectedEmail,
    phoneHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(JSON.stringify(output)).not.toContain("synthetic@example.test");
  expect(JSON.stringify(output)).not.toContain(lookupKey);
});
