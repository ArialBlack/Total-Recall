import { test, expect } from '@playwright/test';

test('a signed-in user skips the sign-in page', async ({ page }) => {
  await page.goto('/login');
  await expect(page).toHaveURL('/');
});

test('the sidebar opens every section', async ({ page }) => {
  await page.goto('/');
  const sidebar = page.locator('aside');

  // [sidebar link, url, text that proves the screen rendered]
  const sections: [string, string, string | RegExp][] = [
    ['Search', '/search', 'By meaning and by words'],
    ['To-do', '/todo', 'Nothing to do yet'],
    ['Collections', '/collections', 'Recipes'],
    ['Tags', '/tags', /0 tags/],
    ['Feed', '/', /E2E/],
  ];
  for (const [link, url, text] of sections) {
    await sidebar.getByRole('button', { name: link, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.locator('main').getByText(text).first()).toBeVisible();
  }

  await sidebar.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(page).toHaveURL('/favorites');
});

test('collections from the database are in the sidebar and open', async ({ page }) => {
  await page.goto('/');
  await page.locator('aside').getByRole('button', { name: /Travel/ }).click();
  await expect(page).toHaveURL(/\/collections\/[\w-]+$/);
  await expect(page.getByRole('heading', { name: 'Travel', level: 1 })).toBeVisible();
  await expect(page.getByText('Places and routes')).toBeVisible();
});

test('settings open from the user menu', async ({ page }) => {
  await page.goto('/');
  await page.locator('aside').getByText('e2e@total-recall.local').click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page).toHaveURL('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('an unknown collection is a 404', async ({ page }) => {
  const res = await page.goto('/collections/does-not-exist');
  expect(res?.status()).toBe(404);
});

test.describe(() => {
  // Far from the server's zone: the feed's greeting and date differ from a server render, and a
  // hydration mismatch would re-render the whole document and drop the theme class
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  test('the theme choice survives a reload, also in a time zone far from the server’s', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    const wasDark = ((await html.getAttribute('class')) ?? '').includes('dark');
    await page.locator('aside').getByRole('button', { name: wasDark ? 'Light theme' : 'Dark theme' }).click();
    await page.reload();
    if (wasDark) await expect(html).not.toHaveClass(/\bdark\b/);
    else await expect(html).toHaveClass(/\bdark\b/);
    // The greeting is the browser's
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (night|morning|afternoon|evening), /);
  });
});
