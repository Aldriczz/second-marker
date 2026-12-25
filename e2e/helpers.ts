import type { Browser, Page } from '@playwright/test';

export async function signIn(page: Page, name: 'ratna' | 'nadia' | 'bram' | 'citra') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${name}@example.com`);
  await page.getByLabel('Password').fill('demo-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
}

/** A second person with their own cookies. */
export async function newPerson(browser: Browser, name: 'ratna' | 'nadia' | 'bram' | 'citra') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, name);
  return page;
}
