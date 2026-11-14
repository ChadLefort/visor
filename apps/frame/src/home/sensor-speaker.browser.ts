import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT, type FrameEntity } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, photoShown, test } from '../testing/frame.fixture';
import { fixtureHistory, fixtureHome } from '../testing/sections.fixture';
import type { FrameServer } from '../testing/server.fixture';

// Mid-afternoon in the page's zone: a week back from it marks seven midnights before Now.
const NOW = Date.parse('2026-11-11T15:00:00Z');

test.use({ ...FRAME_SCREEN, now: NOW });

// A second speaker that groups, so Play on has somewhere to go.
const OFFICE: FrameEntity = {
  id: 'media.office',
  kind: 'media',
  name: 'Office speaker',
  area: 'office',
  state: 'idle',
  sensitive: false,
  mediaControls: ['group'],
};

const showHome = async (page: Page, frame: FrameServer, openFrame: () => Promise<void>) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'home',
        title: 'Home',
        areaChips: false,
        pages: [
          {
            cards: [
              {
                id: 'temp',
                kind: 'entity',
                entity: 'sensor.living_temperature',
                x: 0,
                y: 1,
                w: 6,
                h: 2,
              },
              { id: 'kitchen', kind: 'entity', entity: 'media.kitchen', x: 6, y: 1, w: 8, h: 2 },
              { id: 'office', kind: 'entity', entity: OFFICE.id, x: 0, y: 3, w: 5, h: 2 },
            ],
          },
        ],
      },
    ],
  });
  frame.push('home', { ...fixtureHome(), entities: [...fixtureHome().entities, OFFICE] });
  frame.push('history', fixtureHistory(NOW));
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

const homeCalls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

test("a sensor's arrow opens its reading with today's low, high and average, and longer ranges", async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await page.getByRole('button', { name: 'Temperature settings' }).tap();

  await expect(page.getByRole('heading', { name: 'Temperature' })).toBeVisible();
  await expect(page.locator('.sensor-now')).toHaveText('71.7°');
  await expect(page.locator('.sensor-stat-label')).toHaveText([/^Low/, /^High/, 'Average']);
  await expect(page.locator('.sensor-stat-note').last()).toHaveText('24 hours');
  await expect(page.locator('.sensor-chart .sensor-line')).toHaveCount(1);
  await expect(page.locator('.sensor-mark').last()).toHaveText('Now');
  // The room's humidity and the thermostat sit under the graph.
  await expect(page.locator('.sensor-related')).toContainText('Humidity 61.8%');

  const asked = page.waitForRequest('**/api/frame/home/history/sensor.living_temperature/7');

  await page.getByRole('button', { name: '7 days' }).tap();
  await asked;
  await expect(page.getByRole('button', { name: '7 days' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.sensor-stat-note').last()).toHaveText('7 days');
  await expect(page.locator('.sensor-mark')).toHaveCount(8);

  // A failed read says so in place, and Try again reads it again.
  frame.failNext('/home/history/sensor.living_temperature/30');
  await page.getByRole('button', { name: '30 days' }).tap();
  await expect(page.locator('.sensor-chart')).toContainText("Couldn't load 30 days.");
  await page.getByRole('button', { name: 'Try again' }).tap();
  await expect(page.locator('.sensor-chart .sensor-line')).toHaveCount(1);

  // A room reading opens its own screen.
  await page.getByRole('button', { name: 'Humidity 61.8%' }).tap();
  await expect(page.getByRole('heading', { name: 'Humidity' })).toBeVisible();
  await expect(page.getByRole('button', { name: '24 h' })).toHaveAttribute('aria-pressed', 'true');
});

test("a speaker's arrow opens its track, transport, volume, speakers and what's next", async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await page.getByRole('button', { name: 'Kitchen speaker settings' }).tap();

  await expect(page.getByRole('heading', { name: 'Kitchen speaker' })).toBeVisible();
  await expect(page.locator('.detail-title')).toContainText('Kitchen, playing from Spotify');
  await expect(page.locator('.media-track-title')).toHaveText('Morning playlist');
  await expect(page.locator('.media-track-artist')).toHaveText('Bon Iver, Bon Iver');
  await expect(page.locator('.media-art img')).toHaveAttribute(
    'src',
    /media-art\/media\.kitchen\/art1$/,
  );
  await expect(page.locator('.media-times span').last()).toHaveText('5:36');
  await expect(page.locator('.media-queue')).toContainText('Towers');
  await expect(page.locator('.media-volume-value')).toHaveText('45');

  await page.getByRole('button', { name: 'Shuffle' }).tap();
  await page.getByRole('button', { name: 'Repeat all' }).tap();
  await page.getByRole('button', { name: 'Office speaker' }).tap();
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();

  // A tap three quarters along the volume sets it there.
  const volume = page.locator('.media-volume .light-track');
  const box = await volume.boundingBox();

  if (!box) throw new Error('The volume bar has no box.');

  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);

  await expect
    .poll(() => homeCalls(frame))
    .toEqual([
      { entity: 'media.kitchen', service: 'shuffle_set', data: { shuffle: true } },
      { entity: 'media.kitchen', service: 'repeat_set', data: { mode: 'one' } },
      { entity: 'media.kitchen', service: 'join', data: { members: ['media.office'] } },
      { entity: 'media.kitchen', service: 'media_play_pause' },
      { entity: 'media.kitchen', service: 'volume_set', data: { volume: 75 } },
    ]);
  await expect(page.locator('.media-volume-value')).toHaveText('75');
});

test('a speaker that only plays and pauses shows just its track and transport', async ({
  page,
  frame,
  openFrame,
}) => {
  await showHome(page, frame, openFrame);
  await page.getByRole('button', { name: 'Office speaker settings' }).tap();

  await expect(page.locator('.media-track-title')).toHaveText('Nothing playing');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Shuffle' })).toHaveCount(0);
  await expect(page.locator('.media-volume, .media-progress')).toHaveCount(0);
  // Its group has the kitchen speaker in it, which it can join.
  await expect(page.getByRole('button', { name: 'Kitchen speaker' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
