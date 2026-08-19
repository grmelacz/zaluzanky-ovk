import { compactDecrypt, importJWK } from "jose";
import { z } from "zod";
import {
  APPLICANT_JWE_ALG,
  APPLICANT_JWE_ENC,
  applicantPayloadV2Schema,
  parseApplicantJweProtectedHeader,
} from "@/server/crypto/applicant-jwe";
import type { ApplicantPrivateJwk } from "@/server/crypto/applicant-keygen";

const verificationApplicationSchema = z
  .object({
    applicationId: z.string().min(1),
    electionId: z.string().min(1),
    precinctId: z.string().min(1),
    pollingPlaceId: z.string().min(1),
    status: z.enum(["ACTIVE", "RELEASED"]),
    encryptionKeyId: z.string().min(1),
    jwe: z.string().min(1),
  })
  .strict();

export const phase97VerificationBundleSchema = z
  .object({
    schemaVersion: z.literal(1),
    recordCount: z.number().int().min(0).max(10_000),
    applications: z.array(verificationApplicationSchema).max(10_000),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    if (bundle.recordCount !== bundle.applications.length)
      ctx.addIssue({
        code: "custom",
        message: "Verification bundle count mismatch.",
      });
    if (
      bundle.applications.some(
        (application, index) =>
          index > 0 &&
          bundle.applications[index - 1]!.applicationId >=
            application.applicationId,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Verification bundle ordering is invalid.",
      });
    }
  });

export type Phase97VerificationBundle = z.infer<
  typeof phase97VerificationBundleSchema
>;

export async function verifyPhase97ApplicantRecords(input: {
  expectedKeyId: string;
  privateJwk: ApplicantPrivateJwk;
  applications: Phase97VerificationBundle["applications"];
}): Promise<Phase97VerificationBundle> {
  const privateKey = await importJWK(input.privateJwk, APPLICANT_JWE_ALG);
  for (const application of input.applications) {
    if (application.encryptionKeyId !== input.expectedKeyId)
      throw new Error("Applicant encryption key ID mismatch.");
    parseApplicantJweProtectedHeader(application.jwe, input.expectedKeyId);
    const decrypted = await compactDecrypt(application.jwe, privateKey, {
      keyManagementAlgorithms: [APPLICANT_JWE_ALG],
      contentEncryptionAlgorithms: [APPLICANT_JWE_ENC],
    });
    const payload = applicantPayloadV2Schema.parse(
      JSON.parse(new TextDecoder().decode(decrypted.plaintext)),
    );
    if (
      payload.precinctId !== application.precinctId ||
      payload.pollingPlaceId !== application.pollingPlaceId
    ) {
      throw new Error("Applicant association mismatch.");
    }
  }
  return phase97VerificationBundleSchema.parse({
    schemaVersion: 1,
    recordCount: input.applications.length,
    applications: input.applications,
  });
}
