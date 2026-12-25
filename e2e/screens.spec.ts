import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { signIn } from './helpers.ts';

async function check(page: Page, screen: string) {
  // Not the frame that is shown while a page is loading.
  await page.getByRole('heading', { level: 1 }).waitFor();
  // Next.js can send the title a moment after the content.
  await expect(page).toHaveTitle(/Second Marker$/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${screen} scrolls sideways`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.html}`),
    screen,
  ).toEqual([]);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1366, height: 768 },
]) {
  test(`screens fit ${viewport.width} px and pass the accessibility rules`, async ({ page }) => {
    const refused: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) refused.push(message.text());
    });
    await page.setViewportSize(viewport);
    await page.goto('/login');
    await check(page, 'login');
    await page.goto('/forgot-password');
    await check(page, 'forgotten password');
    await page.goto('/set-password#invented');
    await check(page, 'new password');

    await page.goto('/no-such-page');
    await check(page, 'not found');

    await signIn(page, 'ratna');
    await page.getByRole('heading', { name: 'Assignments' }).waitFor();
    await check(page, 'assignments');
    await page.getByRole('link', { name: 'Database design report' }).click();
    await page.getByRole('heading', { name: 'All submissions' }).waitFor();
    await check(page, 'dashboard');
    await page.getByRole('link', { name: 'Compare the marks of S-014' }).click();
    await page.getByRole('button', { name: 'Set final mark' }).waitFor();
    await check(page, 'comparison');
    await page.goBack();
    await expect(page.getByText('0 points apart, but the lines differ', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Compare the marks of S-037' }).click();
    await page.getByRole('heading', { name: 'S-037: the same total, but different marks' }).waitFor();
    await check(page, 'comparison of single lines');
    await page.goto('/assignments/new');
    await check(page, 'new assignment');
    await page.goto('/people');
    await check(page, 'people');
    await page.goto('/account');
    await check(page, 'account');

    await page.goto('/assignments');
    await page.getByRole('link', { name: 'REST API exercise' }).click();
    await page.getByLabel(/a file for W-004/).waitFor({ state: 'attached' });
    await check(page, 'dashboard before marking');

    await page.goto('/assignments');
    await page.getByRole('link', { name: 'Midterm: sorting and graphs' }).click();
    await page.getByRole('heading', { name: 'All submissions' }).waitFor();
    await check(page, 'dashboard with pages');
    const tabs = page.getByRole('navigation', { name: 'Assignment' });
    await tabs.getByRole('link', { name: 'Import' }).click();
    await page.getByRole('heading', { name: 'Rejected rows' }).waitFor();
    await check(page, 'import');
    await tabs.getByRole('link', { name: 'Allocation' }).click();
    await page.getByRole('button', { name: 'Make a plan' }).click();
    await page.getByRole('heading', { name: 'The plan' }).waitFor();
    await check(page, 'allocation');
    await tabs.getByRole('link', { name: 'Marker analysis' }).click();
    await page.getByRole('heading', { name: 'How to read this' }).waitFor();
    await check(page, 'marker analysis');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');

    await signIn(page, 'nadia');
    await page.getByRole('heading', { name: 'left to mark' }).waitFor();
    await check(page, 'queue');
    await page.getByRole('link', { name: 'S-028', exact: true }).click();
    await page.getByRole('heading', { name: 'Mark S-028' }).waitFor();
    await check(page, 'marking');
    expect(refused, 'refused by the content security policy').toEqual([]);
  });
}

test('a wrong password is explained, and nothing is open without a session', async ({ page }) => {
  await page.goto('/assignments');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill('yusuf@example.com');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Email or password is not correct.')).toBeVisible();
});

test('a marker cannot open a page of the coordinator', async ({ page }) => {
  await signIn(page, 'nadia');
  await page.goto('/assignments');
  await expect(page.getByRole('heading', { name: 'Nothing here for this account' })).toBeVisible();
});
