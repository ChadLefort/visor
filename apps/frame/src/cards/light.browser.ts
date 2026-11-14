import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/shared/frame';

import { expect, FRAME_SCREEN, pauseClock, photoShown, test } from '../testing/frame.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

/** A tab with the kitchen light alone on a 4 by 2 card, open. */
const openLight = async (page: Page, frame: FrameServer, openFrame: () => Promise<void>) => {
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'lights',
        title: 'Lights',
        areaChips: false,
        pages: [
          {
            cards: [
              {
                id: 'lamp',
                kind: 'entity',
                entity: 'light.kitchen_ceiling',
                x: 0,
                y: 1,
                w: 4,
                h: 2,
              },
            ],
          },
        ],
      },
      DEFAULT_FRAME_LAYOUT.tabs[0],
    ],
  });
  await openFrame();
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();

  const track = page.locator('.light-track');
  const box = await track.boundingBox();

  if (!box) throw new Error('No brightness track');

  return { track, box };
};

const calls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

test('sets exactly the step a tap lands near on the small light card', async ({
  page,
  frame,
  openFrame,
}) => {
  const { track, box } = await openLight(page, frame, openFrame);

  // 12 px right of the 30 mark still means 30.
  await track.tap({ position: { x: box.width * 0.3 + 12, y: box.height / 2 } });
  await expect(page.locator('.card-status')).toHaveText('30%');
  await expect.poll(() => calls(frame)).toHaveLength(1);
  expect(calls(frame)).toEqual([
    { entity: 'light.kitchen_ceiling', service: 'turn_on', data: { brightness: 30 } },
  ]);
});

test('sends a drag at most every 250 ms and once on release, on the same tab', async ({
  page,
  frame,
  openFrame,
}) => {
  await page.clock.install();

  const { box } = await openLight(page, frame, openFrame);
  const y = box.y + box.height / 2;
  // Twenty moves 50 ms apart on the page's own clock.
  const took = 20 * 50;

  await pauseClock(page);
  await page.mouse.move(box.x + box.width * 0.05, y);
  await page.mouse.down();

  for (let step = 1; step <= 20; step++) {
    await page.mouse.move(box.x + box.width * (0.05 + (0.85 * step) / 20), y);
    await page.clock.runFor(50);
  }

  await page.mouse.up();

  await expect(page.locator('.card-status')).toHaveText('90%');
  await expect
    .poll(() => calls(frame).at(-1))
    .toEqual({
      entity: 'light.kitchen_ceiling',
      service: 'turn_on',
      data: { brightness: 90 },
    });
  // One at the start, one per 250 ms after, and the last on release.
  expect(calls(frame).length).toBeGreaterThan(2);
  expect(calls(frame).length).toBeLessThanOrEqual(Math.ceil(took / 250) + 2);
  await expect(
    page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Lights' }),
  ).toHaveAttribute('aria-current', 'page');
});
