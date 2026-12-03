import { expect, test } from '@playwright/test';

/** End-to-end flows against the browser build (encrypted IndexedDB vault). */

async function onboard(page: import('@playwright/test').Page, pin?: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Name').fill('Nabil');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('.onb-acc-name').first().fill('DBBL');
  await page.locator('.onb-acc .money input').first().fill('10000');
  await page.getByRole('button', { name: 'Continue' }).click();
  if (pin) {
    await page.getByLabel('PIN', { exact: true }).fill(pin);
    await page.getByLabel('Repeat PIN').fill(pin);
    await page.getByRole('button', { name: 'Set PIN & finish' }).click();
  } else {
    await page.getByRole('button', { name: 'Skip for now' }).click();
  }
  await expect(page.locator('.shell')).toBeVisible({ timeout: 15_000 });
}

test('add an expense and see the balance update', async ({ page }) => {
  await onboard(page);
  await page.getByRole('button', { name: /New transaction|Add transaction/ }).first().click();
  await page.locator('.txf-amount input').fill('1500');
  await page.getByRole('radio', { name: 'Food & dining' }).click();
  await page.getByLabel('Description').fill('Kacchi');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.locator('.hero-balance')).toContainText('8,500');
});

test('PIN lock protects data and survives reload', async ({ page }) => {
  await onboard(page, '123456');
  await page.reload();
  await expect(page.locator('.lock')).toBeVisible();
  await page.locator('.pin-input').fill('000000');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lock-err')).toContainText('Incorrect');
  await page.locator('.pin-input').fill('123456');
  await page.keyboard.press('Enter');
  await expect(page.locator('.shell')).toBeVisible({ timeout: 15_000 });
});

test('monthly plan budget can be edited inline', async ({ page }) => {
  await onboard(page);
  await page.goto('/#/plan');
  await page.locator('[aria-label="Expenses"]').getByRole('button', { name: /Add expense line/ }).click();
  await page.getByLabel('Category').click();
  await page.getByRole('option', { name: 'Market' }).click();
  await page.getByLabel('Monthly budget').fill('7000');
  await page.getByRole('button', { name: 'Add to plan' }).click();
  await expect(page.locator('[aria-label="Expenses"] tfoot')).toContainText('7,000');
});
