import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { link, open, rm } from "node:fs/promises";

function outputPath(args: readonly string[]): string {
  const forwarded = args[0] === "--" ? args.slice(1) : args;
  if (forwarded.length !== 2 || forwarded[0] !== "--output" || !forwarded[1]) {
    throw new Error(
      "Usage: pnpm secrets:generate -- --output /absolute/path/to/runtime-secrets.env",
    );
  }
  const path = resolve(forwarded[1]);
  if (path.startsWith(`${resolve(".")}/`)) {
    throw new Error("Secret output must be outside the repository.");
  }
  return path;
}

async function writeNewSecretFile(
  path: string,
  contents: string,
): Promise<void> {
  const temporary = resolve(
    dirname(path),
    `.${randomBytes(16).toString("hex")}.tmp`,
  );
  let created = false;
  try {
    const handle = await open(temporary, "wx", 0o600);
    created = true;
    await handle.writeFile(contents, "utf8");
    await handle.sync();
    await handle.close();
    await link(temporary, path);
    await rm(temporary);
  } catch (error) {
    if (created) await rm(temporary, { force: true });
    throw error;
  }
}

const destination = outputPath(process.argv.slice(2));
await writeNewSecretFile(
  destination,
  [
    `AUTH_SECRET=${randomBytes(32).toString("base64url")}`,
    `APPLICANT_LOOKUP_HMAC_KEY=${randomBytes(48).toString("base64url")}`,
    "",
  ].join("\n"),
);
console.info(`Created secret file: ${destination}`);
console.info("Generated variables: AUTH_SECRET, APPLICANT_LOOKUP_HMAC_KEY");
