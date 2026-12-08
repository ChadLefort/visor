import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { openSettingsLayout } from '../settings-layout.fixture';
import { sharingBackend } from './sharing.fixture';

for (const [device, width] of [
  ['a phone', 390],
  ['a desktop', 1280],
] as const) {
  test(`a Nearby row keeps its Link button in line with its text on ${device}`, async ({
    page,
    openFixture,
  }) => {
    await fakeBackend(page, sharingBackend().handle);
    await openSettingsLayout(page, openFixture, 'instances', width, 900);

    const row = page.locator('#nearby li', { hasText: 'Annex' });

    await expect(row).toBeVisible();

    const [name, button, box] = await Promise.all([
      row.getByText('Annex', { exact: true }).boundingBox(),
      row.getByRole('button', { name: 'Link Annex' }).boundingBox(),
      row.boundingBox(),
    ]);

    if (!name || !button || !box) throw new Error('The Nearby row isn’t laid out.');

    if (width === 390) expect(Math.round(button.x)).toBe(Math.round(name.x));
    else expect(button.y).toBeLessThan(name.y + name.height);

    expect(button.x).toBeGreaterThanOrEqual(box.x);
    expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
  });
}
