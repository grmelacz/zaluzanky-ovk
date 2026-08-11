import { randomBytes } from "node:crypto";

console.info(`AUTH_SECRET=${randomBytes(32).toString("base64url")}`);
console.info(`APPLICANT_LOOKUP_HMAC_KEY=${randomBytes(48).toString("base64url")}`);
console.info("# Generate applicant JWE public configuration with: pnpm applicant-keygen -- --output /safe/path/private.jwe");
