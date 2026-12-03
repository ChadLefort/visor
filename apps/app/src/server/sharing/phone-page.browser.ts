import { expect, test } from '@visor/testing/browser/browser.fixture';

import { phonePage } from './phone-page';

test('the phone setup page fits a phone and walks through the three steps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(
    phonePage({
      platform: 'ios',
      name: 'Lab Mac',
      url: 'https://visor-lab.local:3141',
      code: 'abcdefghijklmnop',
      fingerprint: 'f'.repeat(64),
      authorityUrl: 'http://visor-lab.local:3140/phone/ca.der?code=abcdefghijklmnop',
      fileName: 'visor-lab.crt',
      nonce: 'fixture',
    }),
  );

  await expect(page.getByRole('heading', { name: 'Set up this iPhone' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download the profile' })).toBeVisible();
  await expect(page.getByText('Turn on full trust')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Visor' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('link', { name: 'Open in the Visor app' })).toHaveAttribute(
    'href',
    /^visor:\/\/pair\?origin=https%3A%2F%2Fvisor-lab\.local%3A3141&ca=f{64}&code=abcdefghijklmnop&caUrl=http%3A%2F%2Fvisor-lab\.local%3A3140%2Fphone%2Fca\.der%3Fcode%3Dabcdefghijklmnop$/,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
