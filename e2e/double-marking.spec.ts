import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { newPerson, signIn } from './helpers.ts';

async function giveMark(page: Page, design: string, writing: string) {
  await page.getByRole('link', { name: 'E-001' }).click();
  await page.getByLabel('Design', { exact: true }).fill(design);
  await page.getByLabel('Comment on Design').fill(`Design is worth ${design}`);
  await page.getByLabel('Writing', { exact: true }).fill(writing);
  await page.getByRole('button', { name: 'Submit mark' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Submit mark' }).click();
}

test('from a new assignment to a settled final mark', async ({ page, browser }) => {
  await signIn(page, 'ratna');
  await page.getByRole('link', { name: 'New assignment' }).click();
  await page.getByLabel('Course').fill('Testing');
  await page.getByLabel('Assignment', { exact: true }).fill('End-to-end report');
  await page.getByLabel('Tolerance', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Remove line 3' }).click();
  await page.getByLabel('Line 1', { exact: true }).fill('Design');
  await page.getByLabel('Maximum').first().fill('30');
  await page.getByLabel('Line 2', { exact: true }).fill('Writing');
  await page.getByLabel('Maximum').last().fill('20');
  await page.getByRole('button', { name: 'Create assignment' }).click();

  await expect(page.getByRole('heading', { name: 'End-to-end report' })).toBeVisible();
  await page.getByLabel('Reference').fill('E-001');
  await page.getByLabel('Submitted work').fill('An invented answer.');
  await page.getByRole('button', { name: 'Add submission' }).click();
  await expect(page.getByText('E-001 was added.')).toBeVisible();
  await page.getByLabel('First marker').selectOption({ label: 'Nadia Pranoto' });
  await page.getByLabel('Second marker').selectOption({ label: 'Bram Santoso' });
  await page.getByRole('button', { name: 'Assign markers to 1' }).click();
  await expect(page.getByRole('cell', { name: 'Nadia Pranoto, not started' })).toBeVisible();

  const nadia = await newPerson(browser, 'nadia');
  await giveMark(nadia, '28', '17.5');
  await expect(nadia.getByText('You will see both marks when the other marker has submitted.')).toBeVisible();

  const bram = await newPerson(browser, 'bram');
  await bram.getByRole('link', { name: 'E-001' }).click();
  await bram.getByRole('heading', { name: 'Mark E-001' }).waitFor();
  const submissionId = new URL(bram.url()).pathname.split('/')[2]!;
  const early = await bram.request.get(`/api/submissions/${submissionId}/comparison`);
  expect(early.status()).toBe(409);
  expect(await early.text()).not.toContain('Design is worth 28');
  await bram.goto(`/submissions/${submissionId}`);
  await expect(bram.getByRole('heading', { name: 'There is nothing to compare yet' })).toBeVisible();

  await bram.goto('/queue');
  await giveMark(bram, '20', '15');
  await bram.getByRole('link', { name: 'See both marks' }).click();
  await expect(bram.getByRole('heading', { name: 'E-001: the marks are 10.5 points apart' })).toBeVisible();
  await expect(bram.getByText('Design is worth 28')).toBeVisible();
  await expect(bram.getByRole('button', { name: 'Set final mark' })).toHaveCount(0);

  await page.reload();
  await page.getByRole('link', { name: 'Compare the marks of E-001' }).click();
  await page.getByRole('button', { name: 'Set final mark' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Give a final mark' })).toBeVisible();
  await page.getByLabel('Final mark').fill('41.25');
  await page.getByRole('button', { name: 'Set final mark' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Write the reason' })).toBeVisible();
  await page.getByLabel('Reason').fill('The design is stronger than the second mark says.');
  await page.getByRole('button', { name: 'Set final mark' }).click();
  await expect(page.getByRole('heading', { name: 'Final mark 41.25 / 50' })).toBeVisible();
  await expect(page.getByText('Set the final mark to 41.25')).toBeVisible();

  await page.getByText('Correct this final mark').click();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
  await page.getByLabel('Correct mark').fill('42');
  await page.getByLabel('Reason').fill('The appendix was not read the first time.');
  await page.getByRole('button', { name: 'Store correction' }).click();
  await expect(page.getByRole('heading', { name: 'Final mark 42 / 50' })).toBeVisible();
  await bram.reload();
  await expect(bram.getByText('Corrected from 41.25 to 42 by Ratna')).toBeVisible();
  await expect(bram.getByText('Correct this final mark')).toHaveCount(0);

  await page.getByRole('link', { name: 'End-to-end report' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download 1 final marks (CSV)' }).click();
  const csv = await readFile(await (await downloading).path(), 'utf8');
  expect(csv).toContain('"E-001","Nadia Pranoto","45.5","Bram Santoso","35","10.5","42","decision",');
});

test('marking with the keyboard only', async ({ page }) => {
  await signIn(page, 'citra');
  await page.getByRole('link', { name: /Continue with/ }).focus();
  await page.keyboard.press('Enter');
  const sql = page.getByLabel('SQL queries', { exact: true });
  const explanation = page.getByLabel('Explanation', { exact: true });
  await sql.focus();
  await page.keyboard.type('12,5');
  await page.keyboard.press('Enter');
  await expect(explanation).toBeFocused();
  await page.keyboard.type('99');
  await expect(page.getByText('0 to 15, in steps of 0.5. This line is not saved.')).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Draft saved')).toBeVisible();

  await page.reload();
  await expect(sql).toHaveValue('12.5');
  // Again until the scripts of the new page listen.
  await expect(async () => {
    await explanation.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
