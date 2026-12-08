import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { unsetConnector } from './connectors-unset.fixture';

test('the API token field is as tall as the address beside it, like the bones it replaces', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, unsetConnector);
  await openFixture(new URL('./Connectors.fixture.tsx', import.meta.url));

  const beszel = page.getByRole('region', { name: 'Beszel' });

  await expect(beszel.getByText('Not set up')).toBeVisible();

  const [address, token] = await Promise.all([
    beszel.getByRole('textbox', { name: 'Address' }).boundingBox(),
    beszel.locator('.password-input').boundingBox(),
  ]);

  if (!address || !token) throw new Error('The Beszel fields aren’t laid out.');

  expect(token.height).toBe(address.height);
});
