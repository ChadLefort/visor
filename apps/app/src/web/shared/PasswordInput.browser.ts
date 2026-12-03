import { expect, test } from '@visor/testing/browser/browser.fixture';

test('shows and hides a password without losing it or submitting the form', async ({
  page,
  openFixture,
}) => {
  const password = page.locator('input[name=password]');

  await openFixture(new URL('./PasswordInput.fixture.tsx', import.meta.url), { styles: false });
  await expect(password).toHaveAttribute('type', 'password');
  await expect(page.locator('input[name=disabled]')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Show password' }).nth(1)).toBeDisabled();
  await expect(password).not.toHaveAttribute('data-bwignore');

  await password.click();
  await page.keyboard.type('fixture password');

  const toggle = page.getByRole('button', { name: 'Show password' }).first();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(password).toHaveAttribute('type', 'text');
  await expect(password).toHaveValue('fixture password');
  await expect(page.locator('body')).not.toHaveAttribute('data-submitted');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveValue('fixture password');
});
