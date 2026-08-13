import ExcelJS from "exceljs";
import { compactDecrypt, decodeProtectedHeader, importJWK, type JWK } from "jose";

const PBES2_ALG = "PBES2-HS512+A256KW";
const ENC = "A256GCM";
const PRIVATE_TYP = "ovk-applicant-private+jwe";
const APPLICANT_ALG = "ECDH-ES+A256KW";
const APPLICANT_TYP = "ovk-applicant+jwe";
const P2C = 220_000;
const XLSX_COLUMNS = ["ID přihlášky", "Datum a čas registrace", "Jméno", "Příjmení", "Datum narození", "Adresa pobytu", "Telefon", "E-mail", "Číslo okrsku", "Volební místo", "Adresa volebního místa", "Městská část"];

type RecordBundle = { applicationId: string; createdAt: string; precinctId: string; pollingPlaceId: string; precinctNumber: string; pollingPlaceName: string; pollingPlaceAddress: string; cityQuarterName: string; encryptionKeyId: string; jwe: string };
type Bundle = { schemaVersion: 1; election: { id: string; name: string; year: number }; exportedAt: string; recordCount: number; keyIds: string[]; applications: RecordBundle[] };
type Applicant = { schemaVersion: 2; firstName: string; lastName: string; dateOfBirth: string; residenceAddress: string; phoneE164: string; email: string; precinctId: string; pollingPlaceId: string; gdprConsent: true };

const form = document.querySelector<HTMLFormElement>("#decrypt-form")!;
const status = document.querySelector<HTMLElement>("#status")!;
const bundleInput = document.querySelector<HTMLInputElement>("#bundle")!;
const keyInput = document.querySelector<HTMLInputElement>("#private-key")!;
const passphraseInput = document.querySelector<HTMLInputElement>("#passphrase")!;

function fail(message: string): never { throw new Error(message); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function asString(value: unknown): string { return typeof value === "string" && value.length > 0 ? value : fail("Neplatný formát souboru."); }
function exact(value: Record<string, unknown>, keys: string[]) { if (Object.keys(value).length !== keys.length || keys.some((key) => !(key in value))) fail("Neplatný formát souboru."); }
function parseBundle(value: unknown): Bundle {
  if (!isRecord(value)) return fail("Neplatný balíček.");
  exact(value, ["schemaVersion", "election", "exportedAt", "recordCount", "keyIds", "applications"]);
  if (value.schemaVersion !== 1 || !isRecord(value.election) || !Array.isArray(value.keyIds) || !Array.isArray(value.applications)) return fail("Neplatný balíček.");
  exact(value.election, ["id", "name", "year"]);
  const applications = value.applications.map((entry) => {
    if (!isRecord(entry)) return fail("Neplatný balíček.");
    exact(entry, ["applicationId", "createdAt", "precinctId", "pollingPlaceId", "precinctNumber", "pollingPlaceName", "pollingPlaceAddress", "cityQuarterName", "encryptionKeyId", "jwe"]);
    return Object.fromEntries(Object.entries(entry).map(([key, item]) => [key, asString(item)])) as RecordBundle;
  });
  if (!Number.isInteger(value.recordCount) || value.recordCount !== applications.length || applications.length > 10_000) return fail("Neplatný balíček.");
  const ids = applications.map((entry) => entry.applicationId);
  if (new Set(ids).size !== ids.length || ids.some((id, index) => index > 0 && ids[index - 1]! >= id)) return fail("Neplatný balíček.");
  const keyIds = value.keyIds.map(asString);
  const expectedKeyIds = [...new Set(applications.map((entry) => entry.encryptionKeyId))].sort();
  if (JSON.stringify(keyIds) !== JSON.stringify(expectedKeyIds)) return fail("Neplatný balíček.");
  return { schemaVersion: 1, election: { id: asString(value.election.id), name: asString(value.election.name), year: typeof value.election.year === "number" ? value.election.year : fail("Neplatný balíček.") }, exportedAt: asString(value.exportedAt), recordCount: value.recordCount, keyIds, applications };
}
function parseApplicant(value: unknown): Applicant {
  if (!isRecord(value)) return fail("Neplatná zašifrovaná přihláška.");
  exact(value, ["schemaVersion", "firstName", "lastName", "dateOfBirth", "residenceAddress", "phoneE164", "email", "precinctId", "pollingPlaceId", "gdprConsent"]);
  if (value.schemaVersion !== 2 || value.gdprConsent !== true) return fail("Neplatná zašifrovaná přihláška.");
  return { schemaVersion: 2, firstName: asString(value.firstName), lastName: asString(value.lastName), dateOfBirth: asString(value.dateOfBirth), residenceAddress: asString(value.residenceAddress), phoneE164: asString(value.phoneE164), email: asString(value.email), precinctId: asString(value.precinctId), pollingPlaceId: asString(value.pollingPlaceId), gdprConsent: true };
}
async function decryptPrivateKey(compact: string, passphrase: string): Promise<JWK> {
  const header = decodeProtectedHeader(compact);
  exact(header as Record<string, unknown>, ["alg", "enc", "kid", "typ", "p2c", "p2s"]);
  if (header.alg !== PBES2_ALG || header.enc !== ENC || header.typ !== PRIVATE_TYP || header.p2c !== P2C || typeof header.p2s !== "string") fail("Neplatný soukromý klíč.");
  const decrypted = await compactDecrypt(compact, new TextEncoder().encode(passphrase), { maxPBES2Count: P2C, keyManagementAlgorithms: [PBES2_ALG], contentEncryptionAlgorithms: [ENC] });
  const key = JSON.parse(new TextDecoder().decode(decrypted.plaintext));
  if (!isRecord(key)) return fail("Neplatný soukromý klíč.");
  exact(key, ["kty", "crv", "x", "d"]);
  if (key.kty !== "OKP" || key.crv !== "X25519" || typeof key.x !== "string" || typeof key.d !== "string") fail("Neplatný soukromý klíč.");
  return key as JWK;
}
function neutralize(value: string): string { return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value; }
function pragueTimestamp(value: string): string { return new Intl.DateTimeFormat("cs-CZ", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Prague" }).format(new Date(value)); }
async function makeWorkbook(bundle: Bundle, key: JWK): Promise<Blob> {
  const cryptoKey = await importJWK(key, APPLICANT_ALG);
  const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Přihlášky"); sheet.addRow(XLSX_COLUMNS);
  for (const record of bundle.applications) {
    const header = decodeProtectedHeader(record.jwe);
    if (header.alg !== APPLICANT_ALG || header.enc !== ENC || header.typ !== APPLICANT_TYP || header.kid !== record.encryptionKeyId) fail("Neplatná zašifrovaná přihláška.");
    const decrypted = await compactDecrypt(record.jwe, cryptoKey, { keyManagementAlgorithms: [APPLICANT_ALG], contentEncryptionAlgorithms: [ENC] });
    const applicant = parseApplicant(JSON.parse(new TextDecoder().decode(decrypted.plaintext)));
    if (applicant.precinctId !== record.precinctId || applicant.pollingPlaceId !== record.pollingPlaceId) fail("Neplatná vazba přihlášky na volební místo.");
    sheet.addRow([record.applicationId, pragueTimestamp(record.createdAt), applicant.firstName, applicant.lastName, applicant.dateOfBirth, applicant.residenceAddress, applicant.phoneE164, applicant.email, record.precinctNumber, record.pollingPlaceName, record.pollingPlaceAddress, record.cityQuarterName].map(neutralize));
  }
  return new Blob([await workbook.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
form.addEventListener("submit", async (event) => {
  event.preventDefault(); status.textContent = "Zpracovávám lokálně…";
  try {
    const bundleFile = bundleInput.files?.[0] ?? fail("Vyberte balíček."); const keyFile = keyInput.files?.[0] ?? fail("Vyberte soukromý klíč.");
    const bundle = parseBundle(JSON.parse(await bundleFile.text())); const passphrase = passphraseInput.value; if (!passphrase) fail("Zadejte heslo.");
    const key = await decryptPrivateKey(await keyFile.text(), passphrase); const blob = await makeWorkbook(bundle, key);
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `ovk-prihlasky-${bundle.election.year}.xlsx`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0);
    status.textContent = "XLSX byl vytvořen. Po použití jej smažte a nástroj zavřete.";
  } catch (error: unknown) {
    // Only the stable error class is exposed to the local console. Do not emit
    // file contents, passphrases, decrypted data, or provider error text.
    console.error("ovk_decryptor_failure", error instanceof Error ? error.name : "unknown");
    status.textContent = "Soubor, klíč nebo heslo nelze ověřit. XLSX nebyl vytvořen.";
  }
  finally { passphraseInput.value = ""; }
});
