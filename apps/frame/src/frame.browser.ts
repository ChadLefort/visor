import type { FrameHome } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from './testing/frame.fixture';
import { fixtureVoice } from './testing/sections.fixture';

test.use(FRAME_SCREEN);

test('pairs through the fragment, drops the code from the address and shows the photos', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();

  await photoShown(page);
  await expect(page.locator('.clock-card')).toBeVisible();
  // The default's idle cards: the clock and the next events.
  await expect(page.locator('.list-widget', { hasText: 'Standup' })).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('');
  expect(frame.openStreams()).toBe(1);
});

test('asks a browser to sign in when Visor answers 401, and says when a code is refused', async ({
  page,
  frame,
}) => {
  await page.goto(frame.url);
  await expect(page.getByRole('link', { name: 'Sign in to Visor' })).toBeVisible();

  // A new load, as the kiosk makes: a fragment change alone wouldn't reload the page.
  await page.goto('about:blank');
  await page.goto(`${frame.url}#pair=not-the-right-code-0000`);
  await expect(page.getByText("This setup code didn't work.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('');
});

test('wakes to Today on a tap and goes back to the photos after a minute without one', async ({
  page,
  openFrame,
}) => {
  await page.clock.install();
  await openFrame();
  await photoShown(page);

  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // A touch at 50 s restarts the minute.
  await page.clock.runFor(50_000);
  await page.getByRole('button', { name: 'Home' }).tap();
  await page.clock.runFor(50_000);
  await expect(page.getByRole('button', { name: 'Kitchen ceiling settings' })).toBeVisible();

  await page.clock.runFor(11_000);
  await expect(page.getByRole('button', { name: 'Show today' })).toBeVisible();
  // The dashboard stays rendered, hidden, so the next tap only shows it.
  await expect(page.locator('.header')).toBeHidden();
});

test('flips a light at once, and puts it back with an error when Home Assistant refuses', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  // A light that doesn't dim: its card's toggle.
  const card = page.locator('.small-card').filter({ hasText: 'Porch light' });
  const porch = card.getByRole('switch', { name: 'Porch light' });

  await expect(porch).toHaveAttribute('aria-checked', 'false');

  frame.delay(400);
  frame.failNext('/home/call');
  await porch.tap();
  await expect(porch).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('alert')).toHaveText(
    "Couldn't change Porch light. It stays as it was.",
  );
  await expect(porch).toHaveAttribute('aria-checked', 'false');

  frame.delay(0);
  await porch.tap();
  await expect(porch).toHaveAttribute('aria-checked', 'true');
  await expect(card.locator('.card-status')).toHaveText('On');
  expect(frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body)).toEqual([
    { entity: 'light.porch', service: 'turn_on' },
    { entity: 'light.porch', service: 'turn_on' },
  ]);
});

test('asks before unlocking the front door, on a dialog Visor words', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const door = page.locator('.small-card').filter({ hasText: 'Front door' });
  const dialog = page.getByRole('dialog', { name: 'Unlock Front door?' });

  await door.getByRole('button', { name: 'Unlock' }).tap();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(door.locator('.card-status')).toHaveText('Locked');

  await door.getByRole('button', { name: 'Unlock' }).tap();
  await dialog.getByRole('button', { name: 'Unlock' }).tap();
  await expect(door.locator('.card-status')).toHaveText('Unlocked');
  // Unlocked, its button locks it again.
  await expect(door.getByRole('button', { name: 'Lock', exact: true })).toBeVisible();
  expect(frame.calls.map(({ body }) => body)).toEqual([
    { entity: 'lock.front_door', service: 'unlock' },
    { entity: 'lock.front_door', service: 'unlock' },
    { entity: 'lock.front_door', service: 'unlock', confirm: 'confirm-lock.front_door-unlock' },
  ]);
});

test('shows the mascot through each voice phase, docked over the photos and full screen when active', async ({
  page,
  frame,
  openFrame,
}) => {
  await page.clock.install();
  await openFrame();
  await photoShown(page);

  const docked = page.locator('.voice.is-docked');

  frame.push('voice', fixtureVoice('listening', { heard: "What's on tomorrow" }));
  await expect(docked).toHaveClass(/is-listening/);
  await expect(docked).toContainText("What's on tomorrow");

  frame.push('voice', fixtureVoice('thinking', { heard: "What's on tomorrow?" }));
  await expect(docked).toContainText('Thinking');

  const reply = 'Two things tomorrow: standup at 9:30, then the dentist at noon.';

  frame.push('voice', fixtureVoice('speaking', { heard: "What's on tomorrow?", reply }));
  await expect(docked.getByLabel(reply)).toBeVisible();

  frame.push('voice', fixtureVoice('idle', { heard: "What's on tomorrow?", reply }));
  await expect(docked).toHaveClass(/is-idle/);
  // The reply stays up a while with nothing looping, then goes.
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity)
          .length,
    ),
  ).toBe(0);
  await page.clock.runFor(9000);
  await expect(docked).toHaveCount(0);

  await page.getByRole('button', { name: 'Show today' }).tap();
  frame.push('voice', fixtureVoice('listening', { heard: 'Turn on the porch light' }));

  const full = page.getByRole('region', { name: 'Visor is listening, Kitchen Voice' });

  await expect(full).toHaveClass(/is-full/);
  await full.getByRole('button', { name: 'Close' }).tap();
  await expect(full).toHaveCount(0);
});

test('keeps the last data and says it is stale when the stream drops, then reconnects', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByText('Fix the export timeout on large boards')).toBeVisible();

  frame.refuseStreams(true);
  frame.dropStreams();
  await expect(page.getByRole('status').filter({ hasText: 'Offline, updated' })).toBeVisible();
  await expect(page.getByText('Fix the export timeout on large boards')).toBeVisible();

  frame.refuseStreams(false);
  await expect.poll(() => frame.openStreams(), { timeout: 10_000 }).toBe(1);
  await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toHaveCount(0);

  frame.push('today', { ...(frame.section('today') as object), needs: [], needsCount: 0 });
  await expect(page.getByText('All clear')).toBeVisible();
});

test('drops a question that comes back after the frame went back to photos', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const release = frame.hold();

  await page
    .locator('.small-card')
    .filter({ hasText: 'Front door' })
    .getByRole('button', { name: 'Unlock' })
    .tap();
  await page.getByRole('button', { name: 'Back to photos' }).tap();
  await expect.poll(() => frame.calls.length).toBe(1);

  const answered = page.waitForResponse('**/api/frame/home/call');

  release();
  expect(await (await answered).json()).toMatchObject({ status: 'confirm' });
  // Past the answer: the photos still take a tap, and no dialog comes up over the dashboard.
  await page.getByRole('button', { name: 'Show today' }).tap();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('steps the thermostat tile from the shown target and sends one call when the taps pause (71 to 74)', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();

  const raise = page.getByRole('button', { name: 'Raise target' });

  await raise.tap();
  await raise.tap();
  await raise.tap();
  await expect(page.locator('.tile-target')).toHaveText('74°');
  await expect.poll(() => frame.calls.length).toBe(1);
  expect(frame.calls[0]?.body).toEqual({
    entity: 'climate.thermostat',
    service: 'set_temperature',
    data: { temperature: 74 },
  });
  await expect(page.locator('.tile-target')).toHaveText('74°');

  // A refused step goes back to what Home Assistant has.
  frame.failNext('/home/call');
  await page.getByRole('button', { name: 'Lower target' }).tap();
  await expect(page.locator('.tile-target')).toHaveText('73°');
  await expect(page.locator('.tile-target')).toHaveText('74°');
  await expect(page.getByRole('alert')).toContainText('Thermostat');
});

test('holds a brightness preset while its call is out, and drops it when refused', async ({
  page,
  frame,
  openFrame,
}) => {
  await openFrame();
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Home' }).tap();
  await page.getByRole('button', { name: 'Kitchen ceiling settings' }).tap();

  const level = page.locator('.level-text');

  await expect(level).toHaveText('80%');
  frame.delay(600);
  await page.getByRole('button', { name: '30', exact: true }).tap();
  await expect(level).toHaveText('30%');
  await expect.poll(() => frame.calls.length).toBe(1);
  await expect(level).toHaveText('30%');
  // Home Assistant took it, so the next failure is the next call's.
  await expect
    .poll(
      () =>
        (frame.section('home') as FrameHome).entities.find(
          ({ id }) => id === 'light.kitchen_ceiling',
        )?.brightness,
    )
    .toBe(30);

  frame.failNext('/home/call');
  await page.getByRole('button', { name: '10', exact: true }).tap();
  await expect(level).toHaveText('10%');
  await expect(level).toHaveText('30%');

  // The power switch turns it back on at its last level, as the tile does.
  frame.delay(0);
  await page.getByRole('switch', { name: 'Kitchen ceiling power' }).tap();
  await page.getByRole('switch', { name: 'Kitchen ceiling power' }).tap();
  await expect
    .poll(() => frame.calls.at(-1)?.body)
    .toEqual({
      entity: 'light.kitchen_ceiling',
      service: 'turn_on',
    });
  await expect(level).toHaveText('30%');
});
