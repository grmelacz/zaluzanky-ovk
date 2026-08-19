import { resolve } from "node:path";
import {
  assertPathOutsideDirectory,
  encryptApplicantPrivateJwk,
  generateApplicantKeyMaterial,
  publicJwkEnvironmentValue,
  writeNewPrivateKeyFile,
} from "@/server/crypto/applicant-keygen";

function parseOutputPath(args: readonly string[]): string {
  const forwardedArgs = args[0] === "--" ? args.slice(1) : args;
  if (
    forwardedArgs.length !== 2 ||
    forwardedArgs[0] !== "--output" ||
    !forwardedArgs[1]
  ) {
    throw new Error(
      "Usage: pnpm applicant-keygen -- --output /absolute/path/to/applicant-private.jwe",
    );
  }
  const outputPath = resolve(forwardedArgs[1]);
  assertPathOutsideDirectory(outputPath, process.cwd());
  return outputPath;
}

async function readHiddenPassphrase(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      "Applicant key generation requires an interactive terminal.",
    );
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolvePassphrase, reject) => {
    const chunks: Buffer[] = [];
    const finish = (error?: Error) => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolvePassphrase(Buffer.concat(chunks).toString("utf8"));
    };
    const onEnd = () =>
      finish(new Error("Passphrase input ended before confirmation."));
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) return finish(new Error("Passphrase input cancelled."));
        if (byte === 4)
          return finish(
            new Error("Passphrase input ended before confirmation."),
          );
        if (byte === 10 || byte === 13) return finish();
        if (byte === 127 || byte === 8) {
          if (chunks.length) chunks.pop();
        } else {
          chunks.push(Buffer.from([byte]));
        }
      }
    };
    process.stdin.on("data", onData);
    process.stdin.once("end", onEnd);
  });
}

const outputPath = parseOutputPath(process.argv.slice(2));
const passphrase = await readHiddenPassphrase("Passphrase: ");
const confirmation = await readHiddenPassphrase("Confirm passphrase: ");
if (!passphrase || passphrase !== confirmation)
  throw new Error("Passphrases do not match.");

const material = await generateApplicantKeyMaterial();
const privateJwe = await encryptApplicantPrivateJwk(
  material.privateJwk,
  passphrase,
  material.keyId,
);
await writeNewPrivateKeyFile(outputPath, privateJwe);

console.log(`Generated applicant private artifact: ${outputPath}`);
console.log(`Public key ID: ${material.keyId}`);
console.log(
  `Public JWK environment variable: APPLICANT_ENCRYPTION_PUBLIC_JWK_B64URL=${publicJwkEnvironmentValue(material.publicJwk)}`,
);
