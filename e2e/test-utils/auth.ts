import { Page, expect } from '@playwright/test';

export interface TestCredentials {
  email: string;
  password: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Add it to .env (gitignored) to run the tests that sign in.`);
  }
  return value;
}

/**
 * Test credentials from environment variables, read only when a test signs in
 */
export const TEST_CREDENTIALS: TestCredentials = {
  get email() {
    return requireEnv('TEST_USER_EMAIL');
  },
  get password() {
    return requireEnv('TEST_USER_PASSWORD');
  },
};

/**
 * Login to the application using test credentials
 * @param page - Playwright page object
 * @param credentials - Optional custom credentials, defaults to TEST_CREDENTIALS
 */
export async function login(page: Page, credentials: TestCredentials = TEST_CREDENTIALS) {
  // Navigate to login page (note: app redirects to /login, not /auth/login)
  await page.goto('/login');
  
  // Wait for login form to be visible
  await page.waitForSelector('input[type="email"]');
  
  // Fill in email using working selector
  await page.fill('input[type="email"]', credentials.email);
  
  // Fill in password using working selector
  await page.fill('input[type="password"]', credentials.password);
  
  // Click login button
  await page.click('ion-button[type="submit"]');
  
  // Wait for successful login (redirect to home or dashboard)
  await page.waitForURL(/\/(home|dashboard|tabs)/);
  
  // Verify we're logged in by checking for user-specific elements
  await expect(page.locator('ion-tab-bar')).toBeVisible();
}

/**
 * Logout from the application
 * @param page - Playwright page object
 */
export async function logout(page: Page) {
  // Navigate to profile/settings page
  await page.goto('/tabs/profile');
  
  // Wait for profile page to load
  await page.waitForSelector('ion-content');
  
  // Look for logout button (adjust selector based on your UI)
  const logoutButton = page.locator('ion-button:has-text("Logout"), ion-item:has-text("Logout")');
  
  if (await logoutButton.isVisible()) {
    await logoutButton.click();
    
    // Wait for redirect to login page (corrected URL pattern)
    await page.waitForURL(/\/login/);
  }
}

/**
 * Check if user is currently logged in
 * @param page - Playwright page object
 * @returns boolean indicating if user is logged in
 */
export async function isLoggedIn(page: Page): Promise<boolean> {
  try {
    // Check for presence of tab bar or other authenticated UI elements
    await page.waitForSelector('ion-tab-bar', { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensure user is logged in before running test
 * @param page - Playwright page object
 * @param credentials - Optional custom credentials
 */
export async function ensureLoggedIn(page: Page, credentials: TestCredentials = TEST_CREDENTIALS) {
  const loggedIn = await isLoggedIn(page);
  
  if (!loggedIn) {
    await login(page, credentials);
  }
}

/**
 * Clear all authentication data (localStorage, sessionStorage, cookies)
 * @param page - Playwright page object
 */
export async function clearAuthData(page: Page) {
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  
  // Clear cookies
  const context = page.context();
  await context.clearCookies();
}