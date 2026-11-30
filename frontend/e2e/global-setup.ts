import { chromium, FullConfig, request } from "@playwright/test";
import fs from "fs";
import path from "path";

/**
 * Logs in once per fixture user via the API directly (not the UI - no need
 * to burn browser time or, more importantly, the auth rate limiter's
 * 20-requests/15min budget once per test). Every test that needs an
 * authenticated session reuses the saved storageState instead of logging in
 * itself, which is both the idiomatic Playwright pattern and the only way
 * to keep a full suite run under the same rate limit real users are
 * protected by.
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:4000/api";
const AUTH_DIR = path.resolve(__dirname, ".auth");

const FIXTURE_USERS = [
  { name: "priya", email: "priya.trader@example.com", password: "TestPass123!" },
  { name: "admin", email: "admin@fundednest.in", password: "ChangeMe123!" },
];

export default async function globalSetup(config: FullConfig) {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const baseURL = config.projects[0]?.use?.baseURL ?? "http://localhost:3000";
  const apiContext = await request.newContext();
  const browser = await chromium.launch();

  for (const user of FIXTURE_USERS) {
    const res = await apiContext.post(`${API_URL}/auth/login`, {
      data: { email: user.email, password: user.password },
    });
    if (!res.ok()) {
      throw new Error(`E2E global setup: failed to log in fixture user ${user.email} (${res.status()})`);
    }
    const { data } = await res.json();

    const page = await browser.newPage({ baseURL });
    await page.goto("/login");
    await page.evaluate(
      ({ accessToken, refreshToken, user }) => {
        localStorage.setItem("fundednest-auth", JSON.stringify({ state: { accessToken, refreshToken, user }, version: 0 }));
        localStorage.setItem("fundednest-onboarding", JSON.stringify({ state: { hasCompletedTour: true }, version: 0 }));
      },
      { accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user },
    );
    await page.context().storageState({ path: path.join(AUTH_DIR, `${user.name}.json`) });
    await page.close();
  }

  await browser.close();
  await apiContext.dispose();
}
