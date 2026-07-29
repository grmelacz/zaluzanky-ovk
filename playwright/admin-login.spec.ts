import { test } from "@playwright/test";

test.describe("admin login", () => {
  test.skip(
    true,
    "Enable in Phase 5 after the hardened admin auth contract and remote admin E2E fixture flow are implemented.",
  );

  test("logs an admin into the protected admin interface", async () => {});
});
