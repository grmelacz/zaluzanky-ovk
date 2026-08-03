import { describe, expect, it, vi } from "vitest";
import { checkWorkerDatabaseHealth } from "@/worker/health";
import { isWorkerHealthCheckCommand } from "@/worker";

describe("worker database health check", () => {
  it("only enters health-check mode when explicitly requested", () => {
    expect(isWorkerHealthCheckCommand(["--healthcheck"])).toBe(true);
    expect(isWorkerHealthCheckCommand([])).toBe(false);
  });

  it("reports healthy after a database round trip and disconnects", async () => {
    const prisma = {
      $queryRawUnsafe: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    };

    await expect(checkWorkerDatabaseHealth(prisma)).resolves.toBe(true);
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledWith("SELECT 1");
    expect(prisma.$disconnect).toHaveBeenCalledOnce();
  });

  it("reports unhealthy without exposing the database error and disconnects", async () => {
    const prisma = {
      $queryRawUnsafe: vi.fn().mockRejectedValue(new Error("database unavailable")),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    };

    await expect(checkWorkerDatabaseHealth(prisma)).resolves.toBe(false);
    expect(prisma.$disconnect).toHaveBeenCalledOnce();
  });
});
