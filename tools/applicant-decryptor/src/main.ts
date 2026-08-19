import ExcelJS from "exceljs";
import {
  CompactEncrypt,
  compactDecrypt,
  decodeProtectedHeader,
  importJWK,
  calculateJwkThumbprint,
  type JWK,
} from "jose";

const PBES2_ALG = "PBES2-HS512+A256KW";
const ENC = "A256GCM";
const PRIVATE_TYP = "ovk-applicant-private+jwe";
const APPLICANT_ALG = "ECDH-ES+A256KW";
const APPLICANT_TYP = "ovk-applicant+jwe";
const P2C = 220_000;
const XLSX_COLUMNS = [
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
];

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
type Bundle = {
  schemaVersion: 1 | 2;
  election: { id: string; name: string; year: number };
  exportedAt: string;
  recordCount: number;
  keyIds: string[];
  applications: RecordBundle[];
};
type Applicant = {
  schemaVersion: 2;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  residenceAddress: string;
  phoneE164: string;
  email: string;
  precinctId: string;
  pollingPlaceId: string;
  gdprConsent: true;
};

const form = document.querySelector<HTMLFormElement>("#decrypt-form")!;
const status = document.querySelector<HTMLElement>("#status")!;
const bundleInput = document.querySelector<HTMLInputElement>("#bundle")!;
const keyInput = document.querySelector<HTMLInputElement>("#private-key")!;
const passphraseInput =
  document.querySelector<HTMLInputElement>("#passphrase")!;
const rotationForm = document.querySelector<HTMLFormElement>("#rotation-form")!;
const rotationStatus = document.querySelector<HTMLElement>("#rotation-status")!;
const rotationRequestInput =
  document.querySelector<HTMLInputElement>("#rotation-request")!;
const rotationKeyInput = document.querySelector<HTMLInputElement>(
  "#rotation-private-key",
)!;
const rotationPassphraseInput = document.querySelector<HTMLInputElement>(
  "#rotation-passphrase",
)!;
const rotationTargetJwkInput = document.querySelector<HTMLInputElement>(
  "#rotation-target-jwk",
)!;
const rotationLookupKeyInput = document.querySelector<HTMLInputElement>(
  "#rotation-lookup-key",
)!;

function fail(message: string): never {
  throw new Error(message);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asString(value: unknown): string {
  return typeof value === "string" && value.length > 0
    ? value
    : fail("Neplatný formát souboru.");
}
function exact(value: Record<string, unknown>, keys: string[]) {
  if (
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !(key in value))
  )
    fail("Neplatný formát souboru.");
}
function parseBundle(value: unknown): Bundle {
  if (!isRecord(value)) return fail("Neplatný balíček.");
  exact(value, [
    "schemaVersion",
    "election",
    "exportedAt",
    "recordCount",
    "keyIds",
    "applications",
  ]);
  if (
    (value.schemaVersion !== 1 && value.schemaVersion !== 2) ||
    !isRecord(value.election) ||
    !Array.isArray(value.keyIds) ||
    !Array.isArray(value.applications)
  )
    return fail("Neplatný balíček.");
  exact(value.election, ["id", "name", "year"]);
  const applications = value.applications.map((entry) => {
    if (!isRecord(entry)) return fail("Neplatný balíček.");
    const locationKey =
      value.schemaVersion === 2 ? "municipalPartName" : "cityQuarterName";
    exact(entry, [
      "applicationId",
      "createdAt",
      "precinctId",
      "pollingPlaceId",
      "precinctNumber",
      "pollingPlaceName",
      "pollingPlaceAddress",
      locationKey,
      "encryptionKeyId",
      "jwe",
    ]);
    const parsed = Object.fromEntries(
      Object.entries(entry).map(([key, item]) => [key, asString(item)]),
    );
    return {
      ...parsed,
      municipalPartName:
        value.schemaVersion === 2 ? asString(entry.municipalPartName) : "—",
    } as RecordBundle;
  });
  if (
    !Number.isInteger(value.recordCount) ||
    value.recordCount !== applications.length ||
    applications.length > 10_000
  )
    return fail("Neplatný balíček.");
  const ids = applications.map((entry) => entry.applicationId);
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id, index) => index > 0 && ids[index - 1]! >= id)
  )
    return fail("Neplatný balíček.");
  const keyIds = value.keyIds.map(asString);
  const expectedKeyIds = [
    ...new Set(applications.map((entry) => entry.encryptionKeyId)),
  ].sort();
  if (JSON.stringify(keyIds) !== JSON.stringify(expectedKeyIds))
    return fail("Neplatný balíček.");
  return {
    schemaVersion: value.schemaVersion,
    election: {
      id: asString(value.election.id),
      name: asString(value.election.name),
      year:
        typeof value.election.year === "number"
          ? value.election.year
          : fail("Neplatný balíček."),
    },
    exportedAt: asString(value.exportedAt),
    recordCount: value.recordCount,
    keyIds,
    applications,
  };
}
function parseApplicant(value: unknown): Applicant {
  if (!isRecord(value)) return fail("Neplatná zašifrovaná přihláška.");
  exact(value, [
    "schemaVersion",
    "firstName",
    "lastName",
    "dateOfBirth",
    "residenceAddress",
    "phoneE164",
    "email",
    "precinctId",
    "pollingPlaceId",
    "gdprConsent",
  ]);
  if (value.schemaVersion !== 2 || value.gdprConsent !== true)
    return fail("Neplatná zašifrovaná přihláška.");
  return {
    schemaVersion: 2,
    firstName: asString(value.firstName),
    lastName: asString(value.lastName),
    dateOfBirth: asString(value.dateOfBirth),
    residenceAddress: asString(value.residenceAddress),
    phoneE164: asString(value.phoneE164),
    email: asString(value.email),
    precinctId: asString(value.precinctId),
    pollingPlaceId: asString(value.pollingPlaceId),
    gdprConsent: true,
  };
}
async function decryptPrivateKey(
  compact: string,
  passphrase: string,
): Promise<JWK> {
  const header = decodeProtectedHeader(compact);
  exact(header as Record<string, unknown>, [
    "alg",
    "enc",
    "kid",
    "typ",
    "p2c",
    "p2s",
  ]);
  if (
    header.alg !== PBES2_ALG ||
    header.enc !== ENC ||
    header.typ !== PRIVATE_TYP ||
    header.p2c !== P2C ||
    typeof header.p2s !== "string"
  )
    fail("Neplatný soukromý klíč.");
  const decrypted = await compactDecrypt(
    compact,
    new TextEncoder().encode(passphrase),
    {
      maxPBES2Count: P2C,
      keyManagementAlgorithms: [PBES2_ALG],
      contentEncryptionAlgorithms: [ENC],
    },
  );
  const key = JSON.parse(new TextDecoder().decode(decrypted.plaintext));
  if (!isRecord(key)) return fail("Neplatný soukromý klíč.");
  exact(key, ["kty", "crv", "x", "d"]);
  if (
    key.kty !== "OKP" ||
    key.crv !== "X25519" ||
    typeof key.x !== "string" ||
    typeof key.d !== "string"
  )
    fail("Neplatný soukromý klíč.");
  return key as JWK;
}
function neutralize(value: string): string {
  return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
}
function pragueTimestamp(value: string): string {
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: "Europe/Prague",
  }).format(new Date(value));
}
function czechBirthDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return fail("Neplatné datum narození v přihlášce.");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    return fail("Neplatné datum narození v přihlášce.");
  return `${match[3]}.${match[2]}.${match[1]}`;
}
async function makeWorkbook(bundle: Bundle, key: JWK): Promise<Blob> {
  const cryptoKey = await importJWK(key, APPLICANT_ALG);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Přihlášky");
  sheet.addRow(XLSX_COLUMNS);
  for (const record of bundle.applications) {
    const header = decodeProtectedHeader(record.jwe);
    if (
      header.alg !== APPLICANT_ALG ||
      header.enc !== ENC ||
      header.typ !== APPLICANT_TYP ||
      header.kid !== record.encryptionKeyId
    )
      fail("Neplatná zašifrovaná přihláška.");
    const decrypted = await compactDecrypt(record.jwe, cryptoKey, {
      keyManagementAlgorithms: [APPLICANT_ALG],
      contentEncryptionAlgorithms: [ENC],
    });
    const applicant = parseApplicant(
      JSON.parse(new TextDecoder().decode(decrypted.plaintext)),
    );
    if (
      applicant.precinctId !== record.precinctId ||
      applicant.pollingPlaceId !== record.pollingPlaceId
    )
      fail("Neplatná vazba přihlášky na volební místo.");
    sheet.addRow(
      [
        record.precinctNumber,
        applicant.firstName,
        applicant.lastName,
        czechBirthDate(applicant.dateOfBirth),
        applicant.residenceAddress,
        "",
        applicant.phoneE164,
        applicant.email,
        record.applicationId,
        pragueTimestamp(record.createdAt),
        record.pollingPlaceName,
        record.pollingPlaceAddress,
        record.municipalPartName,
      ].map(neutralize),
    );
  }
  return new Blob([await workbook.xlsx.writeBuffer()], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

type RotationRecord = {
  applicationId: string;
  precinctId: string;
  pollingPlaceId: string;
  encryptionKeyId: string;
  jwe: string;
  fingerprint: string;
};
type RotationRequest = {
  schemaVersion: 1;
  operationId: string;
  kind: "APPLICANT_JWE" | "LOOKUP_HMAC";
  electionId: string;
  createdAt: string;
  expiresAt: string;
  nonce: string;
  recordCount: number;
  records: RotationRecord[];
  sourceEncryptionKeyId?: string;
  targetEncryptionKeyId?: string;
  sourceLookupHashVersion?: number;
  targetLookupHashVersion?: number;
};

function parseRotationRequest(value: unknown): RotationRequest {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    (value.kind !== "APPLICANT_JWE" && value.kind !== "LOOKUP_HMAC")
  )
    return fail("Neplatný požadavek rotace.");
  const common = [
    "schemaVersion",
    "operationId",
    "kind",
    "electionId",
    "createdAt",
    "expiresAt",
    "nonce",
    "recordCount",
    "records",
  ];
  const keys =
    value.kind === "APPLICANT_JWE"
      ? [...common, "sourceEncryptionKeyId", "targetEncryptionKeyId"]
      : [...common, "sourceLookupHashVersion", "targetLookupHashVersion"];
  exact(value, keys);
  if (
    !Array.isArray(value.records) ||
    !Number.isInteger(value.recordCount) ||
    value.recordCount !== value.records.length ||
    value.records.length > 10_000
  )
    return fail("Neplatný požadavek rotace.");
  const records = value.records.map((entry) => {
    if (!isRecord(entry)) return fail("Neplatný požadavek rotace.");
    exact(entry, [
      "applicationId",
      "precinctId",
      "pollingPlaceId",
      "encryptionKeyId",
      "jwe",
      "fingerprint",
    ]);
    return {
      applicationId: asString(entry.applicationId),
      precinctId: asString(entry.precinctId),
      pollingPlaceId: asString(entry.pollingPlaceId),
      encryptionKeyId: asString(entry.encryptionKeyId),
      jwe: asString(entry.jwe),
      fingerprint: asString(entry.fingerprint),
    };
  });
  if (
    records.some(
      (record, index) =>
        index > 0 && records[index - 1]!.applicationId >= record.applicationId,
    )
  )
    return fail("Neplatný požadavek rotace.");
  const result: RotationRequest = {
    schemaVersion: 1,
    operationId: asString(value.operationId),
    kind: value.kind,
    electionId: asString(value.electionId),
    createdAt: asString(value.createdAt),
    expiresAt: asString(value.expiresAt),
    nonce: asString(value.nonce),
    recordCount: value.recordCount,
    records,
  };
  if (value.kind === "APPLICANT_JWE") {
    result.sourceEncryptionKeyId = asString(value.sourceEncryptionKeyId);
    result.targetEncryptionKeyId = asString(value.targetEncryptionKeyId);
  } else {
    const sourceLookupHashVersion = value.sourceLookupHashVersion;
    const targetLookupHashVersion = value.targetLookupHashVersion;
    if (
      typeof sourceLookupHashVersion !== "number" ||
      typeof targetLookupHashVersion !== "number" ||
      !Number.isInteger(sourceLookupHashVersion) ||
      !Number.isInteger(targetLookupHashVersion) ||
      targetLookupHashVersion !== sourceLookupHashVersion + 1
    )
      return fail("Neplatný požadavek rotace.");
    result.sourceLookupHashVersion = sourceLookupHashVersion;
    result.targetLookupHashVersion = targetLookupHashVersion;
  }
  return result;
}

async function decryptRotationApplicant(
  record: RotationRecord,
  key: JWK,
): Promise<Applicant> {
  const header = decodeProtectedHeader(record.jwe);
  if (
    header.alg !== APPLICANT_ALG ||
    header.enc !== ENC ||
    header.typ !== APPLICANT_TYP ||
    header.kid !== record.encryptionKeyId
  )
    fail("Neplatná zašifrovaná přihláška.");
  const decrypted = await compactDecrypt(
    record.jwe,
    await importJWK(key, APPLICANT_ALG),
    {
      keyManagementAlgorithms: [APPLICANT_ALG],
      contentEncryptionAlgorithms: [ENC],
    },
  );
  const applicant = parseApplicant(
    JSON.parse(new TextDecoder().decode(decrypted.plaintext)),
  );
  if (
    applicant.precinctId !== record.precinctId ||
    applicant.pollingPlaceId !== record.pollingPlaceId
  )
    fail("Neplatná vazba přihlášky na volební místo.");
  return applicant;
}

function canonicalBase64url32(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return fail("Neplatný lookup klíč.");
  const decoded = Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/")),
    (byte) => byte.charCodeAt(0),
  );
  if (decoded.byteLength !== 32) return fail("Neplatný lookup klíč.");
  return decoded;
}

async function lookupHash(
  key: Uint8Array,
  kind: "email" | "phone",
  value: string,
): Promise<string> {
  const keyBytes = key.buffer.slice(
    key.byteOffset,
    key.byteOffset + key.byteLength,
  ) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(`ovk-lookup-hmac-v1\0${kind}\0${value}`),
  );
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = "Zpracovávám lokálně…";
  try {
    const bundleFile = bundleInput.files?.[0] ?? fail("Vyberte balíček.");
    const keyFile = keyInput.files?.[0] ?? fail("Vyberte soukromý klíč.");
    const bundle = parseBundle(JSON.parse(await bundleFile.text()));
    const passphrase = passphraseInput.value;
    if (!passphrase) fail("Zadejte heslo.");
    const key = await decryptPrivateKey(await keyFile.text(), passphrase);
    const blob = await makeWorkbook(bundle, key);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `ovk-prihlasky-${bundle.election.year}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
    status.textContent =
      "XLSX byl vytvořen. Po použití jej smažte a nástroj zavřete.";
  } catch (error: unknown) {
    // Only the stable error class is exposed to the local console. Do not emit
    // file contents, passphrases, decrypted data, or provider error text.
    console.error(
      "ovk_decryptor_failure",
      error instanceof Error ? error.name : "unknown",
    );
    status.textContent =
      "Soubor, klíč nebo heslo nelze ověřit. XLSX nebyl vytvořen.";
  } finally {
    passphraseInput.value = "";
  }
});

rotationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  rotationStatus.textContent = "Zpracovávám lokálně…";
  try {
    const requestFile =
      rotationRequestInput.files?.[0] ?? fail("Vyberte požadavek rotace.");
    const keyFile =
      rotationKeyInput.files?.[0] ?? fail("Vyberte soukromý klíč.");
    const request = parseRotationRequest(JSON.parse(await requestFile.text()));
    const passphrase = rotationPassphraseInput.value;
    if (!passphrase) fail("Zadejte heslo.");
    const privateKey = await decryptPrivateKey(
      await keyFile.text(),
      passphrase,
    );
    const applicants = await Promise.all(
      request.records.map((record) =>
        decryptRotationApplicant(record, privateKey),
      ),
    );
    let result: Record<string, unknown>;
    let filename: string;
    if (request.kind === "APPLICANT_JWE") {
      const encodedJwk = rotationTargetJwkInput.value;
      const target = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(
            atob(encodedJwk.replace(/-/g, "+").replace(/_/g, "/")),
            (byte) => byte.charCodeAt(0),
          ),
        ),
      );
      if (
        !isRecord(target) ||
        target.kty !== "OKP" ||
        target.crv !== "X25519" ||
        typeof target.x !== "string"
      )
        fail("Neplatný cílový veřejný klíč.");
      const targetKeyId = await calculateJwkThumbprint(target as JWK);
      if (targetKeyId !== request.targetEncryptionKeyId)
        fail("Neplatný cílový veřejný klíč.");
      const targetKey = await importJWK(target as JWK, APPLICANT_ALG);
      const records = await Promise.all(
        request.records.map(async (record, index) => ({
          applicationId: record.applicationId,
          jwe: await new CompactEncrypt(
            new TextEncoder().encode(JSON.stringify(applicants[index]!)),
          )
            .setProtectedHeader({
              alg: APPLICANT_ALG,
              enc: ENC,
              kid: targetKeyId,
              typ: APPLICANT_TYP,
            })
            .encrypt(targetKey),
        })),
      );
      result = {
        schemaVersion: 1,
        operationId: request.operationId,
        kind: request.kind,
        electionId: request.electionId,
        createdAt: request.createdAt,
        expiresAt: request.expiresAt,
        nonce: request.nonce,
        sourceEncryptionKeyId: request.sourceEncryptionKeyId,
        targetEncryptionKeyId: request.targetEncryptionKeyId,
        recordCount: records.length,
        records,
      };
      filename = `ovk-applicant-key-rotation-${request.operationId}.result.json`;
    } else {
      const key = canonicalBase64url32(rotationLookupKeyInput.value);
      const records = await Promise.all(
        request.records.map(async (record, index) => ({
          applicationId: record.applicationId,
          emailHash: await lookupHash(
            key,
            "email",
            applicants[index]!.email.trim().toLowerCase(),
          ),
          phoneHash: await lookupHash(
            key,
            "phone",
            applicants[index]!.phoneE164,
          ),
        })),
      );
      result = {
        schemaVersion: 1,
        operationId: request.operationId,
        kind: request.kind,
        electionId: request.electionId,
        createdAt: request.createdAt,
        expiresAt: request.expiresAt,
        nonce: request.nonce,
        sourceLookupHashVersion: request.sourceLookupHashVersion,
        targetLookupHashVersion: request.targetLookupHashVersion,
        recordCount: records.length,
        records,
      };
      filename = `ovk-lookup-hmac-rotation-${request.operationId}.result.json`;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(result)], { type: "application/json" }),
    );
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
    rotationStatus.textContent =
      "Výsledek rotace byl vytvořen v tomto nástroji. Soubor nejdřív ověřte v administraci.";
  } catch (error: unknown) {
    console.error(
      "ovk_rotation_failure",
      error instanceof Error ? error.name : "unknown",
    );
    rotationStatus.textContent =
      "Požadavek, klíč nebo heslo nelze ověřit. Výsledek nebyl vytvořen.";
  } finally {
    rotationPassphraseInput.value = "";
    rotationLookupKeyInput.value = "";
  }
});
