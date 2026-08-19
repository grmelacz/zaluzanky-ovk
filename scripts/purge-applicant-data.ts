import { getPrismaClient } from "@/server/db/client";

const confirmation = "--confirm-october-2026";
const dryRun = process.argv.includes("--dry-run");

if (!dryRun && !process.argv.includes(confirmation)) {
  throw new Error(
    `Refusing purge: first run --dry-run, then provide ${confirmation}.`,
  );
}

const prisma = getPrismaClient();

try {
  const applications = await prisma.application.findMany({
    select: { id: true },
  });
  const applicationIds = applications.map((application) => application.id);
  const [outboxCount, auditCount] =
    applicationIds.length === 0
      ? [0, 0]
      : await Promise.all([
          prisma.emailOutbox.count({
            where: { applicationId: { in: applicationIds } },
          }),
          prisma.auditLog.count({
            where: {
              entityType: "Application",
              entityId: { in: applicationIds },
            },
          }),
        ]);
  const report = {
    applications: applicationIds.length,
    outboxRows: outboxCount,
    applicantAuditRows: auditCount,
  };
  if (dryRun) {
    console.info("applicant_data_purge_dry_run", report);
  } else {
    await prisma.$transaction(async (tx) => {
      if (applicationIds.length > 0) {
        await tx.emailOutbox.deleteMany({
          where: { applicationId: { in: applicationIds } },
        });
        await tx.auditLog.deleteMany({
          where: {
            entityType: "Application",
            entityId: { in: applicationIds },
          },
        });
        await tx.application.deleteMany({
          where: { id: { in: applicationIds } },
        });
      }
      await tx.auditLog.create({
        data: {
          actorType: "SYSTEM",
          entityType: "ApplicantDataPurge",
          entityId: "october-2026",
          action: "applicant_data_purged",
          payloadJson: report,
        },
      });
    });
    console.info("applicant_data_purge_completed", report);
  }
} finally {
  await prisma.$disconnect();
}
