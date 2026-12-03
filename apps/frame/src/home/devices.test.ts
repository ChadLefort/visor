import { expect, it } from 'bun:test';

import type { FrameEntity } from '@visor/shared/frame/frame';

import { fixtureHome } from '../testing/sections.fixture';
import {
  coverHasView,
  coverWords,
  fanHasView,
  fanSpeedAt,
  fanSpeeds,
  fanStatus,
  positionText,
  speedsFit,
  tiltAt,
} from './devices';
import { stateText } from './entity';

const byId = (id: string) => {
  const found = fixtureHome().entities.find((entity) => entity.id === id);

  if (!found) throw new Error(`No fixture entity ${id}`);

  return found;
};

const plainFan: FrameEntity = {
  id: 'fan.plain',
  kind: 'fan',
  name: 'Plain',
  state: 'on',
  sensitive: false,
};

it('gives a fan a button per speed, or quarter steps when it has many', () => {
  const fan = byId('fan.bedroom');

  expect(fanSpeeds(fan)).toEqual([
    { percent: 25, label: '1' },
    { percent: 50, label: '2' },
    { percent: 75, label: '3' },
    { percent: 100, label: '4' },
  ]);
  expect(fanSpeeds({ ...fan, speeds: 3 }).map(({ percent }) => percent)).toEqual([33, 67, 100]);
  expect(fanSpeeds({ ...fan, speeds: 100 }).map(({ label }) => label)).toEqual([
    '25%',
    '50%',
    '75%',
    '100%',
  ]);
  expect(fanSpeeds(plainFan)).toEqual([]);
});

it('says the speed a fan runs at, nearest the speed it reports', () => {
  const fan = byId('fan.bedroom');

  expect(fanSpeedAt(fan, 50)).toBe(1);
  expect(fanSpeedAt(fan, 70)).toBe(2);
  expect(fanSpeedAt(fan, 0)).toBeUndefined();
  expect(fanStatus(fan, true)).toBe('Speed 2 of 4');
  expect(fanStatus({ ...fan, speeds: 100, percentage: 40 }, true)).toBe('On, 40%');
  expect(fanStatus(fan, false)).toBe('Off');
  expect(fanStatus(plainFan, true)).toBe('On');
  expect(stateText(fan)).toBe('Speed 2 of 4');
});

it('opens a screen only for a fan or a cover that does more than its card', () => {
  expect(fanHasView(byId('fan.bedroom'))).toBe(true);
  expect(fanHasView(plainFan)).toBe(false);
  expect(fanHasView({ ...plainFan, oscillating: false })).toBe(true);
  expect(coverHasView(byId('cover.living_blinds'))).toBe(true);
  expect(coverHasView(byId('cover.study_desk'))).toBe(false);
});

it('fits the speeds on a fan card only with 48 px for each beside the switch', () => {
  const fan = byId('fan.bedroom');

  expect(speedsFit(fan, 188)).toBe(false);
  expect(speedsFit(fan, 348)).toBe(true);
  expect(speedsFit(plainFan, 1000)).toBe(false);
});

it("words a cover's directions, position and tilt", () => {
  expect(coverWords(byId('cover.study_desk'))).toEqual({ up: 'Up', down: 'Down' });
  expect(coverWords(byId('cover.living_blinds'))).toEqual({ up: 'Open', down: 'Close' });
  expect([0, 40, 100].map(positionText)).toEqual(['Closed', '40% open', 'Open']);
  expect([10, 40, 80].map(tiltAt)).toEqual([0, 50, 100]);
});
