import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { newPerson, signIn } from './helpers.ts';

async function openMidterm(page: Page, tab: string) {
  await page.getByRole('link', { name: 'Midterm: sorting and graphs' }).click();
  await page.getByRole('navigation', { name: 'Assignment' }).getByRole('link', { name: tab }).click();
}

test('from a file to work for the markers, without loading a page again', async ({ page, browser }) => {
  const nadia = await newPerson(browser, 'nadia');
  const left = nadia.getByRole('heading', { name: 'left to mark' });
  const before = Number.parseInt((await left.textContent())!, 10);

  await signIn(page, 'ratna');
  await openMidterm(page, 'Import');
  await expect(page.getByRole('heading', { name: '43 submissions added' })).toBeVisible();
  const rows = Array.from({ length: 1500 }, (_, n) => `X-${n},"Answer ${n}, with a comma"`);
  rows[700] = '=1+1,';
  rows[1200] = 'X-3,again';
  await page.getByLabel('CSV file').setInputFiles({
    name: 'retakes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(['reference,work', ...rows].join('\n')),
  });
  await page.getByRole('button', { name: 'Upload and import' }).click();
  await expect(page.getByRole('heading', { name: '1,498 submissions added' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1500');
  await expect(page.getByRole('row', { name: '1202 X-3 reference appears earlier in this file' })).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download 2 rejected rows (CSV)' }).click();
  const csv = await readFile(await (await downloading).path(), 'utf8');
  expect(csv).toContain(`"702","'=1+1",`);

  await page.getByRole('link', { name: 'Plan who marks them' }).click();
  await expect(page.getByRole('heading', { name: '1,541 submissions without markers' })).toBeVisible();
  await page.getByLabel('Yusuf Arman').uncheck();
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByRole('heading', { name: 'The plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Assign 1,541 submissions' }).click();
  await expect(page.getByText('1,541 submissions assigned.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Every submission has two markers' })).toBeVisible();

  // Nobody touched this page. The number comes from the live connection, through Next.js. The share of
  // one marker is 440, or 385 when accounts.spec.ts has invited another one.
  await expect.poll(async () => Number.parseInt((await left.textContent())!, 10)).toBeGreaterThan(before + 300);
});

test('a wrong file is refused with a reason', async ({ page }) => {
  await signIn(page, 'ratna');
  await openMidterm(page, 'Import');
  await page.getByRole('button', { name: 'Upload and import' }).click();
  await expect(page.getByText('Choose a CSV file first.')).toBeVisible();
  await page.getByLabel('CSV file').setInputFiles({
    name: 'names.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,answer\nA,B'),
  });
  await page.getByRole('button', { name: 'Upload and import' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'reference' })).toBeVisible();
});

test('a file for one submission reaches its marker, and a disguised one is refused', async ({ page, browser }) => {
  await signIn(page, 'ratna');
  await page.getByRole('link', { name: 'REST API exercise' }).click();
  const field = page.getByLabel('Add a file for W-001');
  await field.setInputFiles({ name: 'work.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<p>Not a PDF</p>') });
  await expect(page.getByText('This is not a PDF, PNG or JPEG file, whatever its name says.')).toBeVisible();
  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await field.setInputFiles({ name: 'Andi_Wijaya.png', mimeType: 'image/png', buffer: picture });
  await expect(page.getByRole('link', { name: 'Open the file of W-001' })).toBeVisible();

  await page.getByLabel('First marker').selectOption({ label: 'Nadia Pranoto' });
  await page.getByLabel('Second marker').selectOption({ label: 'Bram Santoso' });
  for (const other of ['W-002', 'W-003', 'W-004']) await page.getByRole('checkbox', { name: other }).uncheck();
  await page.getByRole('button', { name: 'Assign markers to 1' }).click();
  await expect(page.getByRole('cell', { name: 'Nadia Pranoto, not started' })).toBeVisible();

  const nadia = await newPerson(browser, 'nadia');
  await nadia.getByRole('link', { name: 'W-001', exact: true }).click();
  const opening = nadia.waitForEvent('popup');
  await nadia.getByRole('link', { name: 'Open the file of W-001' }).click();
  const file = await opening;
  await file.waitForLoadState();
  // The marker sees the reference and never the name that the file had.
  expect(file.url()).toContain('W-001.png');
  expect(file.url()).not.toContain('Andi');
  expect(await file.evaluate(() => document.contentType)).toBe('image/png');
});

test('a page of another site cannot change anything', async ({ page }) => {
  await signIn(page, 'ratna');
  await openMidterm(page, 'Import');
  const id = page.url().split('/').at(-2);
  const headers = { origin: 'https://evil.example' };
  const signOut = await page.request.post('/api/auth/logout', { headers });
  const upload = await page.request.post(`/api/assignments/${id}/import-uploads`, { headers, data: { name: 'a.csv', size: 9 } });
  expect([signOut.status(), upload.status()]).toEqual([403, 403]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('the analysis finds the two planted markers and calls them signals', async ({ page }) => {
  await signIn(page, 'ratna');
  await openMidterm(page, 'Marker analysis');
  await expect(page.getByRole('heading', { name: '2 signals to check' })).toBeVisible();
  // A scatter that rounds to 0.0 is said in words, because "usually 0.0 points off" reads as perfect.
  await expect(page.getByText('too small to measure')).toBeVisible();
  // The late submissions are not marked yet.
  await expect(page.getByText(/Preliminary. \d+ of [\d,]+ submissions have both marks/)).toBeVisible();
  await expect(page.getByText('It is not a judgement of a person')).toBeVisible();
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('Joko Prasetya')).toContainText(/To check: \d\.\d points lower/);
  await expect(row('Maya Siregar')).toContainText(/To check: usually \d+\.\d points off/);
});

test('a page that was cut off catches up by itself', async ({ page, context, browser }) => {
  await signIn(page, 'ratna');
  await openMidterm(page, 'Allocation');
  const heading = page.getByRole('heading', { name: '1 submission without markers' });
  await context.route('**/api/events', (route) => route.abort());
  // A hidden tab closes its connection. Coming back while the server is away is a failed connection.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('Not live. Connecting again')).toBeVisible();
  // An event from before the cut may still cause one read of the page, up to a second later.
  await page.waitForTimeout(1200);

  const second = await newPerson(browser, 'ratna');
  await second.getByRole('link', { name: 'Midterm: sorting and graphs' }).click();
  await second.getByRole('textbox', { name: /^Reference/ }).fill('LATE-1');
  await second.getByLabel('Submitted work').fill('An invented answer.');
  await second.getByRole('button', { name: 'Add submission' }).click();
  await expect(second.getByText('LATE-1 was added.')).toBeVisible();
  await expect(heading).toBeHidden();

  await context.unroute('**/api/events');
  await expect(heading).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Not live. Connecting again')).toBeHidden();
});
