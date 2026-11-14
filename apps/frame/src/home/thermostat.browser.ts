import { FRAME_GLYPHS } from '@visor/shared/frame-glyphs';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';

test.use(FRAME_SCREEN);

test("follows the thermostat's action and mode, with every choice whole", async ({
  page,
  openFrame,
}) => {
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  // The owner's: cooling mode, idle.
  const tile = page.locator('.tile').filter({ has: page.getByText(/^Thermostat$/) });

  await expect(tile).toContainText('Idle, cool at 71°');
  await expect(tile).toContainText('72° now, 41% humidity');

  await tile.getByRole('button', { name: /^Thermostat/ }).tap();
  await expect(page.locator('.climate-status')).toHaveText('Idle, cool at 71°');
  await expect(page.locator('.climate-status')).toHaveClass(/is-quiet/);

  const mode = page.getByRole('group', { name: 'Mode' });
  const preset = page.getByRole('group', { name: 'Preset' });

  await expect(mode.getByRole('button')).toHaveText(['Off', 'Heat', 'Cool']);
  await expect(mode).toHaveClass(/segments/);
  await expect(page.getByRole('group', { name: 'Fan' }).getByRole('button')).toHaveText([
    'On',
    'Auto',
    'Diffuse',
  ]);

  // Too long for one row, the presets wrap as chips, each name whole.
  await expect(preset).toHaveClass(/choices/);
  await expect(preset.getByRole('button')).toHaveText([
    'No hold',
    'Hold until',
    'Permanent hold',
    'Temporary hold',
    'Vacation hold',
  ]);
  await expect(preset.getByRole('button', { name: 'Permanent hold' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const cut = await preset
    .getByRole('button')
    .evaluateAll(
      (buttons) =>
        buttons.filter(
          (button) =>
            button.scrollWidth > button.clientWidth ||
            getComputedStyle(button).textOverflow === 'ellipsis',
        ).length,
    );

  expect(cut).toBe(0);
});

test('draws a desk lift as a plain cover, not a garage door', async ({ page, openFrame }) => {
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const icon = (name: string) =>
    page
      .locator('.tile')
      .filter({ has: page.getByText(name, { exact: true }) })
      .locator('.tile-icon path')
      .first()
      .getAttribute('d');

  expect(await icon("Pig's Desk")).toBe(FRAME_GLYPHS.arrowUpDown[0][1].d);
  expect(await icon('Garage door')).toBe(FRAME_GLYPHS.garage[0][1].d);
});

test("draws a cover's up, stop and down as Home Assistant does, whatever its state", async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const card = (name: string) => page.locator('.small-card').filter({ hasText: name });

  // The card's own buttons, not the garage door's arrow to its sheet.
  const labels = (name: string) =>
    card(name)
      .locator('.card-control')
      .getByRole('button')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

  const calls = () => frame.calls.map(({ body }) => body);

  await expect.poll(() => labels("Pig's Desk")).toEqual(['Open', 'Stop', 'Close']);
  await expect.poll(() => labels('Garage door')).toEqual(['Open', 'Stop', 'Close']);

  // Pig's Desk says closed, a guess its template makes, yet Close is there and goes as asked, its
  // state left to Home Assistant.
  const close = card("Pig's Desk").getByRole('button', { name: 'Close' });

  await expect(close).toBeEnabled();
  await close.tap();
  await expect.poll(calls).toEqual([{ entity: 'cover.pigs_desk', service: 'close_cover' }]);
  await expect(card("Pig's Desk").locator('.card-status')).toHaveText('Closed');

  // The garage door's Stop goes at once; its Open asks first.
  await card('Garage door').getByRole('button', { name: 'Stop' }).tap();
  await expect.poll(calls).toHaveLength(2);
  expect(calls()[1]).toEqual({ entity: 'cover.garage', service: 'stop_cover' });
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await card('Garage door').getByRole('button', { name: 'Open' }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
});
