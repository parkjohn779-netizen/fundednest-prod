import { Page, expect } from "@playwright/test";

export async function loginAs(page: Page, email: string, password: string) {
  await page.goto("/login");
  // Every Playwright test starts with a clean browser profile, so the
  // first-visit onboarding tour would otherwise pop up and block every
  // subsequent interaction on the dashboard - pre-seed its "seen" flag.
  await page.evaluate(() => {
    localStorage.setItem("fundednest-onboarding", JSON.stringify({ state: { hasCompletedTour: true }, version: 0 }));
  });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log In" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}
