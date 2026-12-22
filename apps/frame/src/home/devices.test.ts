import { expect, test } from 'bun:test';

import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import {
  COVER_WORDS_CASES,
  DEVICE_VIEW_CASES,
  FAN_STATUS_CASES,
  POSITION_TEXT_CASES,
  SPEEDS_FIT_CASES,
} from './device-cases';
import type { DeviceCase } from './device-cases';
import {
  coverHasView,
  coverWords,
  fanHasView,
  fanStatus,
  positionText,
  speedsFit,
} from './devices';
import { stateText } from './entity';

const entity = ({ kind, ...fields }: DeviceCase): FrameEntity => ({
  id: `${kind}.case`,
  kind,
  name: 'Case',
  state: 'on',
  sensitive: false,
  ...fields,
});

test.each(FAN_STATUS_CASES.map((each) => [each.name, each] as const))(
  'says how %s runs',
  (_, { device, on, shows }) => {
    expect(fanStatus(entity(device), on)).toBe(shows);
  },
);

test('says how a fan runs as its state', () => {
  expect(stateText(entity({ kind: 'fan', speeds: 4, percentage: 50 }))).toBe('Speed 2 of 4');
});

test.each(DEVICE_VIEW_CASES.map((each) => [each.name, each] as const))(
  'whether %s opens a screen of its own',
  (_, { device, opens }) => {
    expect((device.kind === 'fan' ? fanHasView : coverHasView)(entity(device))).toBe(opens);
  },
);

test('fits the speeds on a fan card only with 48 px for each beside the switch', () => {
  for (const { device, width, fits } of SPEEDS_FIT_CASES) {
    expect(speedsFit(entity(device), width)).toBe(fits);
  }
});

test("words a cover's directions and position", () => {
  for (const { device, shows } of COVER_WORDS_CASES) {
    expect(coverWords(entity(device))).toEqual(shows);
  }

  for (const { position, shows } of POSITION_TEXT_CASES) expect(positionText(position)).toBe(shows);
});
