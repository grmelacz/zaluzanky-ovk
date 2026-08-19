import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PRIVATE_KEY_PBKDF2_ITERATIONS,
  assertPathOutsideDirectory,
  decryptApplicantPrivateJwk,
  encryptApplicantPrivateJwk,
  generateApplicantKeyMaterial,
  writeNewPrivateKeyFile,
} from "@/server/crypto/applicant-keygen";

describe("applicant key generation", () => {
  it("creates a strict encrypted private JWK with the fixed PBES2 work factor", async () => {
    const material = await generateApplicantKeyMaterial();
    const encrypted = await encryptApplicantPrivateJwk(
      material.privateJwk,
      "correct horse battery staple",
      material.keyId,
    );
    const header = JSON.parse(
      Buffer.from(encrypted.split(".")[0]!, "base64url").toString("utf8"),
    );
    expect(header).toMatchObject({
      p2c: PRIVATE_KEY_PBKDF2_ITERATIONS,
      kid: material.keyId,
    });
    await expect(
      decryptApplicantPrivateJwk(
        encrypted,
        "incorrect passphrase",
        material.keyId,
      ),
    ).rejects.toThrow();
    await expect(
      decryptApplicantPrivateJwk(
        encrypted,
        "correct horse battery staple",
        material.keyId,
      ),
    ).resolves.toEqual(material.privateJwk);
  });

  it("writes the private JWE with 0600 permissions and refuses overwrite", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ovk-applicant-keygen-"));
    const outputPath = join(directory, "private.jwe");
    await writeNewPrivateKeyFile(
      outputPath,
      "header.encryptedKey.iv.ciphertext.tag",
    );
    expect((await stat(outputPath)).mode & 0o777).toBe(0o600);
    await expect(readFile(outputPath, "utf8")).resolves.toBe(
      "header.encryptedKey.iv.ciphertext.tag\n",
    );
    await expect(writeNewPrivateKeyFile(outputPath, "other")).rejects.toThrow();
  });

  it("rejects private-key destinations within the repository after normalization", () => {
    const repositoryRoot = resolve("/workspace/ovk");

    expect(() =>
      assertPathOutsideDirectory(repositoryRoot, repositoryRoot),
    ).toThrow("Private key output must be outside the repository.");
    expect(() =>
      assertPathOutsideDirectory(
        "/workspace/ovk/keys/../private.jwe",
        repositoryRoot,
      ),
    ).toThrow("Private key output must be outside the repository.");
    expect(() =>
      assertPathOutsideDirectory(
        "/workspace/ovk-backup/private.jwe",
        repositoryRoot,
      ),
    ).not.toThrow();
  });
});
