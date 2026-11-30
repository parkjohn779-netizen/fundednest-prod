import { test, expect } from "@playwright/test";
import path from "path";

test.use({ storageState: path.resolve(__dirname, ".auth/priya.json") });

test.describe("Checkout", () => {
  test("logged-in trader clicking Start Challenge reaches checkout for that plan", async ({ page }) => {
    await page.goto("/pricing");
    await page.getByRole("button", { name: /Start Challenge/ }).click();
    await expect(page).toHaveURL(/\/checkout\/[\w-]+/);
  });

  test("billing page validates a real coupon and shows the discount", async ({ page }) => {
    await page.goto("/dashboard/billing");

    await page.getByLabel("Coupon Code").fill("LAUNCH20");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(/applied — \d+% off/i)).toBeVisible();
  });

  test("billing page shows an invoice modal with real payment data", async ({ page }) => {
    await page.goto("/dashboard/billing");

    const invoiceLink = page.getByRole("button", { name: /^INV_/ }).first();
    // This fixture account accumulates payments from prior manual/E2E runs;
    // skip gracefully on a freshly seeded DB with no payment history yet.
    if ((await invoiceLink.count()) === 0) test.skip();
    await invoiceLink.click();
    await expect(page.getByRole("heading", { name: "Invoice" })).toBeVisible();
    await expect(page.getByText("Invoice Number")).toBeVisible();
  });
});
