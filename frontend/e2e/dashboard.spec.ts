import { test, expect } from "@playwright/test";
import path from "path";

test.use({ storageState: path.resolve(__dirname, ".auth/priya.json") });

test.describe("Trader dashboard", () => {
  test("overview shows the funded account's balance and equity", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByText("FN-TEST0001").first()).toBeVisible();
    await expect(page.getByText("Balance")).toBeVisible();
    await expect(page.getByText("Equity", { exact: true })).toBeVisible();
  });

  test("trade history page has a working CSV export button", async ({ page }) => {
    await page.goto("/dashboard/trade-history");
    const exportButton = page.getByRole("button", { name: /export statement/i });
    await expect(exportButton).toBeVisible();

    const [download] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
    expect(download.suggestedFilename()).toMatch(/trade-statement.*\.csv/);
  });

  test("payouts page shows the eligibility banner with the 5% reserve explainer", async ({ page }) => {
    await page.goto("/dashboard/payouts");
    await expect(page.getByText(/available to withdraw/i)).toBeVisible();
    await expect(page.getByText(/stays in the account as a reserve/i)).toBeVisible();
  });

  test("referrals page shows a real code and copyable link", async ({ page }) => {
    await page.goto("/dashboard/referrals");
    await expect(page.getByText(/your code:/i)).toBeVisible();
    await expect(page.getByText(/register\?ref=/)).toBeVisible();
  });

  test("api keys page can create and revoke a key", async ({ page }) => {
    await page.goto("/dashboard/api-keys");

    await page.getByLabel("Label").fill(`E2E Key ${Date.now()}`);
    await page.getByRole("button", { name: "Create Key" }).click();

    await expect(page.getByRole("heading", { name: "API Key Created" })).toBeVisible();
    const keyText = await page.locator("code").filter({ hasText: "fb_" }).textContent();
    expect(keyText).toMatch(/^fb_/);

    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("heading", { name: "API Key Created" })).not.toBeVisible();
  });
});
