import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

const pairing = {
  id: 'fae3d6c9-f928-4aa3-85f2-32c7f3c905cc',
  extensionId: 'a'.repeat(32),
  createdAt: 1_700_000_000_000,
  revokedAt: null,
};

// The fixture has no settings page padding, so this leaves the row about what 390px does in Visor.
test.use({ viewport: { width: 320, height: 844 }, isMobile: true });

test('titles a connection by when it connected and keeps Revoke beside it on a phone', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, () => Response.json({ pairings: [pairing] }));
  await openFixture(new URL('./BrowserExtensionSettings.fixture.tsx', import.meta.url));

  const row = page.locator('.browser-extension-settings .settings-link-row');

  await expect(row.locator('.settings-link-id')).toContainText(pairing.extensionId);
  await expect(row.locator('strong')).toHaveText(/^Connected /);
  expect(
    await row.evaluate((element) => {
      const name = element.querySelector('.settings-link-name')?.getBoundingClientRect();
      const id = element.querySelector('.settings-link-id')?.getBoundingClientRect();
      const revoke = element.querySelector('button')?.getBoundingClientRect();

      if (!name || !id || !revoke) throw new Error('The connection row is missing a part.');

      return {
        contained: id.right <= name.right,
        beside: revoke.left >= name.right && revoke.top < name.bottom,
      };
    }),
  ).toEqual({ contained: true, beside: true });
});
