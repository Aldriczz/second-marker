import { expect, type Page, test } from '@playwright/test';
import { signIn } from './helpers.ts';

async function openSheet(page: Page, reference: string) {
  await page.goto('/queue');
  await page.getByRole('link', { name: reference, exact: true }).click();
  await page.getByRole('heading', { name: `Mark ${reference}` }).waitFor();
}
const field = (page: Page, line: string) => page.getByLabel(line, { exact: true });

test('work done without a connection survives closing the page', async ({ page }) => {
  await signIn(page, 'nadia');
  await openSheet(page, 'S-032');
  await page.route('**/api/**', (route) => route.abort());
  await field(page, 'Normalisation').fill('20');
  await expect(page.getByText('No connection. Your changes are kept in this browser and sent later.')).toBeVisible();
  await page.reload();
  await expect(field(page, 'Normalisation')).toHaveValue('20');

  await page.unroute('**/api/**');
  await expect(page.getByText('Draft saved')).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(field(page, 'Normalisation')).toHaveValue('20');
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('two tabs with one sheet stay together, and ask when they disagree', async ({ page, context }) => {
  await signIn(page, 'nadia');
  await openSheet(page, 'S-028');
  const other = await context.newPage();
  await other.goto(page.url());

  await field(page, 'SQL queries').fill('11');
  await expect(page.getByText('Draft saved')).toBeVisible();
  await expect(field(other, 'SQL queries')).toHaveValue('11');

  // Both change one line, and the first tab cannot hear or send anything in between.
  await page.route('**/api/**', (route) => route.abort());
  await field(page, 'SQL queries').fill('12');
  await expect(page.getByText(/^No connection/)).toBeVisible();
  await field(other, 'SQL queries').fill('13');
  await expect(other.getByText('Draft saved')).toBeVisible();
  await page.unroute('**/api/**');
  await expect(page.getByText('You also changed this line in another window.')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Take the other one' }).click();
  await expect(field(page, 'SQL queries')).toHaveValue('13');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'SQL queries')).toHaveValue('12');
  await expect(field(other, 'SQL queries')).toHaveValue('12', { timeout: 10_000 });
});

test('signing out asks about work that is not saved, and then deletes it in every tab', async ({ page, context }) => {
  await signIn(page, 'bram');
  await openSheet(page, 'S-029');
  await page.route('**/submissions/*/mark', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await field(page, 'Explanation').fill('4');
  await expect(page.getByText(/^No connection/)).toBeVisible();
  const other = await context.newPage();
  await other.goto('/queue');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'One sheet has changes that are not saved' })).toBeVisible();
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(field(page, 'Explanation')).toHaveValue('4');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Delete them and sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(other).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
