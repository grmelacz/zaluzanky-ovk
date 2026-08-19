import { expect, test } from "@playwright/test";

test("public and admin pages apply the self-hosted Montserrat font", async ({
  page,
}) => {
  for (const path of ["/", "/admin/login"]) {
    await page.goto(path);

    await expect
      .poll(async () =>
        page.evaluate(async () => {
          await document.fonts.ready;
          return {
            family: getComputedStyle(document.body).fontFamily,
            loaded: document.fonts.check("16px Montserrat"),
          };
        }),
      )
      .toEqual(
        expect.objectContaining({
          family: expect.stringContaining("Montserrat"),
          loaded: true,
        }),
      );
  }
});
