import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const root = "tools/applicant-decryptor/dist";
const indexPath = join(root, "index.html");
const outputPath = join(root, "ovk-applicant-decryptor.html");

async function main() {
  const index = await readFile(indexPath, "utf8");
  const match = index.match(
    /<script type="module" crossorigin src="\/(assets\/[^\"]+)"><\/script>/,
  );
  if (!match?.[1])
    throw new Error("Vite output did not contain the decryptor script.");
  // A bundled dependency may itself contain a literal closing script tag. Escape
  // it before inlining so the HTML parser cannot terminate the module early.
  const script = (await readFile(join(root, match[1]), "utf8")).replace(
    /<\/script/gi,
    "<" + "\\\\/" + "script",
  );
  const scriptHash = createHash("sha256").update(script).digest("base64");
  const styleMatch = index.match(/<style>([\s\S]*?)<\/style>/);
  if (!styleMatch?.[1])
    throw new Error("Decryptor source did not contain its inline styles.");
  const styleHash = createHash("sha256").update(styleMatch[1]).digest("base64");
  const html = index
    .replace(
      "script-src 'self'; style-src 'self'",
      `script-src 'sha256-${scriptHash}'; style-src 'sha256-${styleHash}'`,
    )
    // Use a callback replacement: bundled JavaScript can contain `$&`, `$\`` or
    // `$'`, which String.replace would otherwise expand as replacement tokens.
    .replace(match[0], () => `<script type="module">${script}</script>`);
  if (
    /(?:src|href)=["'](?:https?:|\/|\.\/|\.\.\/)/i.test(html) ||
    /url\(["']?https?:/i.test(html)
  ) {
    throw new Error(
      "Decryptor artifact must not contain external runtime resources.",
    );
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, { encoding: "utf8", mode: 0o644 });
  await Promise.all([
    rm(indexPath, { force: true }),
    rm(join(root, "assets"), { force: true, recursive: true }),
    rm(join(root, "ovk-applicant-decryptor.sha256"), { force: true }),
  ]);

  const outputs = await readdir(root);
  if (outputs.length !== 1 || outputs[0] !== "ovk-applicant-decryptor.html") {
    throw new Error(
      "Decryptor build must leave exactly one distributable HTML file.",
    );
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
