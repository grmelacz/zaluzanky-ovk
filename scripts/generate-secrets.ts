import { randomBytes } from "node:crypto";

console.info(`AUTH_SECRET=${randomBytes(32).toString("base64url")}`);
console.info(`APPLICANT_LOOKUP_HMAC_KEY=${randomBytes(48).toString("base64url")}`);
console.info(`APPLICANT_ENCRYPTION_KEY_HEX=${randomBytes(32).toString("hex")}`);
console.info(`APPLICANT_ENCRYPTION_KEY_ID=generated-k1`);
