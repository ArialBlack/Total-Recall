import { test, expect } from '@playwright/test';

test('the bottom tab bar navigates between sections', async ({ page }) => {
  await page.goto('/');
  const tabs = page.getByRole('navigation').last();

  await tabs.getByRole('button', { name: 'To-do' }).click();
  await expect(page).toHaveURL('/todo');

  await tabs.getByRole('button', { name: 'Collections' }).click();
  await expect(page).toHaveURL('/collections');

  await tabs.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL('/search');

  await tabs.getByRole('button', { name: 'Feed' }).click();
  await expect(page).toHaveURL('/');
});

test('the avatar in the header opens settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page).toHaveURL('/settings');
});
