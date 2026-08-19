import { readFileSync } from "node:fs";

export const FILE_BACKED_SECRET_NAMES = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "APPLICANT_LOOKUP_HMAC_KEY",
  "RECAPTCHA_API_KEY",
  "MAPY_API_KEY",
  "GMAIL_SMTP_APP_PASSWORD",
] as const;

type SecretName = (typeof FILE_BACKED_SECRET_NAMES)[number];
type EnvironmentValues = Record<string, string | undefined>;

export function resolveSecretFileEnvironment(
  environment: EnvironmentValues,
  readFile: (path: string, encoding: "utf8") => string = readFileSync,
): EnvironmentValues {
  const resolved = { ...environment };

  for (const name of FILE_BACKED_SECRET_NAMES) {
    resolveOneSecretFile(resolved, name, readFile);
  }

  return resolved;
}

function resolveOneSecretFile(
  environment: EnvironmentValues,
  name: SecretName,
  readFile: (path: string, encoding: "utf8") => string,
): void {
  const fileName = `${name}_FILE`;
  const path = environment[fileName]?.trim();
  if (!path) return;
  if (environment[name]?.trim()) {
    throw new Error(`Conflicting ${name} and ${fileName}.`);
  }

  let value: string;
  try {
    value = readFile(path, "utf8").replace(/\r?\n$/, "");
  } catch {
    throw new Error(`Unable to read ${fileName}.`);
  }
  if (!value) throw new Error(`Empty ${fileName}.`);
  environment[name] = value;
  delete environment[fileName];
}
