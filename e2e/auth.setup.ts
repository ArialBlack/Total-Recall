import { test as setup, expect } from '@playwright/test';
import { STORAGE_STATE, TEST_USER } from './env';

/** Signs in once through the real form; other specs reuse the session */
setup('sign in as the test user', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(TEST_USER.email);
  await page.locator('input[name="password"]').fill(TEST_USER.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/');
  await page.context().storageState({ path: STORAGE_STATE });
});
