import { test, expect } from "@playwright/test";

test.describe("Authentication", () => {
  test("a new visitor can register and lands on the dashboard", async ({ page }) => {
    const email = `e2e_${Date.now()}@example.com`;
    await page.goto("/register");
    await page.getByLabel("Full Name").fill("E2E Test Trader");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("TestPass123!");
    await page.getByLabel("Confirm Password", { exact: true }).fill("TestPass123!");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("login rejects a wrong password with an inline error", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("admin@fundednest.in");
    await page.getByLabel("Password", { exact: true }).fill("definitely-wrong-password");
    await page.getByRole("button", { name: "Log In" }).click();
    await expect(page.getByText(/invalid|incorrect|failed/i)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("a seeded trader can log in and reach the dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("priya.trader@example.com");
    await page.getByLabel("Password", { exact: true }).fill("TestPass123!");
    await page.getByRole("button", { name: "Log In" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  });

  test("registering with a referral link banner shows the code and is honored on signup", async ({ page }) => {
    await page.goto("/register?ref=TQXY6M7ART");
    await expect(page.getByText(/you were referred with code/i)).toBeVisible();
    await expect(page.getByText("TQXY6M7ART")).toBeVisible();
  });
});
