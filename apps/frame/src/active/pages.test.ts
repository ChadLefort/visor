import { expect, it } from 'bun:test';

import type { FrameCard } from '@visor/shared/frame';

import { fixtureHome } from '../testing/sections.fixture';
import { shownPages, swipeTo } from './pages';

const card = (
  id: string,
  entity: string,
  x: number,
  y: number,
  w: number,
  h: number,
): FrameCard => ({
  id,
  kind: 'entity',
  entity,
  x,
  y,
  w,
  h,
});

it("shows the owner's pages, or a room's cards from every page packed from the top left", () => {
  const tab = {
    pages: [
      {
        cards: [
          card('lamp', 'light.living_lamp', 8, 5, 4, 2),
          card('fan', 'switch.fan', 0, 1, 4, 2),
        ],
      },
      {
        cards: [
          card('temp', 'sensor.living_temperature', 12, 7, 4, 2),
          card('lock', 'lock.front_door', 0, 1, 4, 2),
        ],
      },
    ],
  };

  const entities = fixtureHome().entities;

  expect(shownPages(tab, undefined, entities)).toHaveLength(2);

  // The living room's three, in reading order page by page, side by side from the first cell.
  const living = shownPages(tab, 'living', entities);

  expect(living).toHaveLength(1);
  expect(living[0]?.map(({ id, x, y }) => [id, x, y])).toEqual([
    ['fan', 0, 1],
    ['lamp', 4, 1],
    ['temp', 8, 1],
  ]);
  expect(shownPages(tab, 'nowhere', entities)).toEqual([[]]);

  // A camera's room comes from the cameras section; weather and lists wait for All.
  const withCamera = {
    pages: [
      {
        cards: [
          { id: 'weather', kind: 'weather-now', x: 0, y: 1, w: 4, h: 3 },
          {
            id: 'door',
            kind: 'camera',
            entity: 'camera.front_door_doorbell',
            x: 4,
            y: 1,
            w: 4,
            h: 3,
          },
        ] satisfies FrameCard[],
      },
    ],
  };

  const porch = [
    { id: 'camera.front_door_doorbell', name: 'Front Door Doorbell', area: 'outside' },
  ];

  expect(
    shownPages(withCamera, 'outside', entities, porch)[0]?.map(({ id, x }) => [id, x]),
  ).toEqual([['door', 0]]);
});

it('swipes page by page, then on to the next tab or back to the last page of the one before', () => {
  const counts = [2, 1, 3];

  expect(swipeTo(counts, { tab: 0, page: 0 }, 1)).toEqual({ tab: 0, page: 1 });
  expect(swipeTo(counts, { tab: 0, page: 1 }, 1)).toEqual({ tab: 1, page: 0 });
  expect(swipeTo(counts, { tab: 2, page: 0 }, -1)).toEqual({ tab: 1, page: 0 });
  expect(swipeTo(counts, { tab: 1, page: 0 }, -1)).toEqual({ tab: 0, page: 1 });
  expect(swipeTo(counts, { tab: 0, page: 0 }, -1)).toBeUndefined();
  expect(swipeTo(counts, { tab: 2, page: 2 }, 1)).toBeUndefined();
});
