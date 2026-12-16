import { test, expect, type Page } from '@playwright/test';
import { createUser, db, signIn } from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

/** The PATCH carrying what (the page also saves the browser's time zone on its own) */
const saved = (page: Page, what: 'ai' | 'instructions') =>
  page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/settings') && r.request().method() === 'PATCH' && !!r.request().postData()?.includes(`"${what}"`) && r.ok()
  );
const aiCard = (page: Page) => page.locator('#settings-ai');
const instructionRow = (page: Page, label: string) => aiCard(page).getByRole('button', { name: new RegExp(`^${label}`) });

test('AI switches and instructions are saved and survive a reload', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user, '/settings');
  const card = aiCard(page);

  // Defaults: everything on, no instructions
  for (const name of ['Short summary', 'Auto-tags', 'Category', 'Text in photos', 'Web search in chat']) {
    await expect(card.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'true');
  }
  await expect(card.getByText('Set', { exact: true })).toHaveCount(0);

  // Two switches off
  let save = saved(page, 'ai');
  await card.getByRole('switch', { name: 'Short summary' }).click();
  await save;
  save = saved(page, 'ai');
  await card.getByRole('switch', { name: 'Web search in chat' }).click();
  await save;

  // The tags instruction (open by default)
  const tags = card.getByLabel('Instructions: Tags');
  await tags.fill('  Tags in English, lowercase  ');
  save = saved(page, 'instructions');
  await card.getByRole('button', { name: 'Save' }).click();
  await save;
  await expect(card.getByRole('button', { name: 'Save' })).toBeDisabled();

  // Photos: another instruction
  await instructionRow(page, 'Photos & screenshots').click();
  await card.getByLabel('Instructions: Photos & screenshots').fill('Transcribe every price tag');
  save = saved(page, 'instructions');
  await card.getByRole('button', { name: 'Save' }).click();
  await save;

  const row = await db().userSettings.findUniqueOrThrow({ where: { userId: user.id } });
  expect(row).toMatchObject({
    aiSummary: false,
    aiWeb: false,
    aiTags: true,
    taggingInstructions: 'Tags in English, lowercase',
    visionInstructions: 'Transcribe every price tag',
    urlInstructions: null,
  });

  await page.reload();
  await expect(card.getByRole('switch', { name: 'Short summary' })).toHaveAttribute('aria-checked', 'false');
  await expect(card.getByRole('switch', { name: 'Web search in chat' })).toHaveAttribute('aria-checked', 'false');
  await expect(card.getByRole('switch', { name: 'Auto-tags' })).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByLabel('Instructions: Tags')).toHaveValue('Tags in English, lowercase');
  // Closed rows with an instruction are marked
  await expect(instructionRow(page, 'Photos & screenshots')).toContainText('Set');
  await expect(instructionRow(page, 'Links')).not.toContainText('Set');

  // Reset: back to the default
  save = saved(page, 'instructions');
  await card.getByRole('button', { name: 'Reset' }).click();
  await save;
  await expect(card.getByLabel('Instructions: Tags')).toHaveValue('');
  expect((await db().userSettings.findUniqueOrThrow({ where: { userId: user.id } })).taggingInstructions).toBeNull();
  await page.reload();
  await expect(card.getByLabel('Instructions: Tags')).toHaveValue('');
});

test('settings API: AI switches and instructions are validated', async ({ page }) => {
  const user = await createUser();
  // The page would save the browser's zone on its own
  await page.route('**/api/v1/settings', (r) => r.abort());
  await signIn(page, user);
  const api = page.request;

  const fresh = await (await api.get('/api/v1/settings')).json();
  expect(fresh).toEqual({ ai: { summary: true, tags: true, category: true, ocr: true, web: true }, instructions: {} });

  for (const data of [
    { ai: { summary: 'no' } },
    { ai: { magic: true } },
    { instructions: { tagging: 'x'.repeat(2001) } },
    { instructions: { poems: 'Rhyme' } },
    { instructions: { tagging: 42 } },
  ]) {
    expect((await api.patch('/api/v1/settings', { data })).status(), JSON.stringify(data).slice(0, 80)).toBe(400);
  }

  const res = await api.patch('/api/v1/settings', {
    data: { ai: { ocr: false }, instructions: { url: 'Summarize in Russian', file: 'Keep numbers' } },
  });
  expect(await res.json()).toEqual({
    ai: { summary: true, tags: true, category: true, ocr: false, web: true },
    instructions: { url: 'Summarize in Russian', file: 'Keep numbers' },
  });
  // "" and null both reset
  const reset = await api.patch('/api/v1/settings', { data: { instructions: { url: '', file: null } } });
  expect((await reset.json()).instructions).toEqual({});
  expect(await (await api.get('/api/v1/settings')).json()).toMatchObject({ ai: { ocr: false }, instructions: {} });
});
