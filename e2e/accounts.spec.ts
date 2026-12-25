import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

const OUTBOX = join(import.meta.dirname, '../outbox');

/** The link in the newest mail to this address. The demo writes mails into a folder. */
async function linkFor(email: string, subject: string): Promise<string> {
  let link = '';
  await expect(async () => {
    const mails = await Promise.all(
      (await readdir(OUTBOX)).sort().map((name) => readFile(join(OUTBOX, name), 'utf8')),
    );
    const newest = mails.filter((mail) => mail.includes(`To: ${email}\nSubject: ${subject}`)).at(-1);
    link = /http:\S+#\S+/.exec(newest ?? '')?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass({ timeout: 10_000 });
  return link;
}

test('an invited marker chooses a password, forgets it, and chooses another', async ({ page, browser }) => {
  const email = 'sari@example.com';
  await signIn(page, 'ratna');
  await page.getByRole('link', { name: 'People' }).click();
  await page.getByLabel('Name').fill('Sari Dewi');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`The invitation to ${email} is on its way.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send again to Sari Dewi' })).toBeVisible();

  const context = await browser.newContext();
  const sari = await context.newPage();
  await sari.goto(await linkFor(email, 'Your invitation'));
  await sari.getByLabel('New password').fill('three small green boats');
  await sari.getByRole('button', { name: 'Store password' }).click();
  await sari.getByRole('link', { name: 'Go to the sign-in page' }).click();
  await sari.getByLabel('Email').fill(email);
  await sari.getByLabel('Password').fill('three small green boats');
  await sari.getByRole('button', { name: 'Sign in' }).click();
  await expect(sari.getByRole('heading', { name: 'Nothing to mark yet' })).toBeVisible();

  const other = await context.newPage();
  await other.goto('/forgot-password');
  await other.getByLabel('Email').fill(email);
  await other.getByRole('button', { name: 'Send me a link' }).click();
  await expect(other.getByText(`If ${email} has an account`)).toBeVisible();
  const newest = await linkFor(email, 'Choose a new password');
  await other.goto(newest);
  await other.getByLabel('New password').fill('four large yellow boats');
  await other.getByRole('button', { name: 'Store password' }).click();
  await expect(other.getByText('Your password is stored.')).toBeVisible();
  // The session from before is gone, and the link is used up.
  await sari.reload();
  await expect(sari).toHaveURL(/\/login$/);
  await other.goto('/login');
  await other.goto(newest);
  await other.getByLabel('New password').fill('five little orange boats');
  await other.getByRole('button', { name: 'Store password' }).click();
  await expect(other.getByText('This link does not work any more. Ask for a new one.')).toBeVisible();
});

test('a script without the nonce does not run', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text());
  });
  await page.goto('/login');
  expect(blocked).toEqual([]);
  await page.evaluate(() => {
    const image = document.createElement('div');
    image.innerHTML = '<img src="x" onerror="document.title = \'taken over\'">';
    document.body.append(image);
  });
  await expect.poll(() => blocked.length).toBeGreaterThan(0);
  await expect(page).not.toHaveTitle('taken over');
});
