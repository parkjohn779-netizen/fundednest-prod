import { test, expect } from "@playwright/test";

test.describe("Public marketing site", () => {
  test("homepage loads with hero, nav, and footer", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /get paid for it/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "FundedNest" }).first()).toBeVisible();
    await expect(page.getByText(/all rights reserved/i)).toBeVisible();
  });

  test("pricing page shows the challenge selector", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByRole("heading", { name: /choose your next challenge/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Two Step" })).toBeVisible();
    await expect(page.getByRole("radio").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Start Challenge/ })).toBeVisible();
  });

  test("challenges page shows the real rule engine numbers", async ({ page }) => {
    await page.goto("/challenges");
    await expect(page.getByText("Daily loss: 3%").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /trading objectives, in full/i })).toBeVisible();
  });

  test("FAQ accordion expands an answer on click", async ({ page }) => {
    await page.goto("/faq");
    const question = page.getByRole("button", { name: /what instruments can i trade/i });
    await question.click();
    await expect(page.getByText(/XAU\/USD, XAG\/USD/i)).toBeVisible();
  });

  test("public payouts page shows real (possibly zero) data, never a crash", async ({ page }) => {
    await page.goto("/payouts");
    await expect(page.getByRole("heading", { name: /recent verified payouts/i })).toBeVisible();
    await expect(page.getByText(/paid out, latest 50/i)).toBeVisible();
  });

  test("education hub links into a real article", async ({ page }) => {
    await page.goto("/education");
    await page.getByRole("link", { name: /daily loss vs\. total loss/i }).click();
    await expect(page).toHaveURL(/\/education\/daily-loss-vs-total-loss/);
    await expect(page.getByRole("heading", { name: "Two different clocks" })).toBeVisible();
  });
});
