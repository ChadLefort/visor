import { expect, test } from 'bun:test';

import {
  cameraVariant,
  CHIPS_CELL,
  climateVariant,
  dialRange,
  eventsVariant,
  FRAME_SIZE_CASES,
  FRAME_TIMELINE_HIT_CASES,
  hitTimelineBlock,
  hoursShown,
  lightVariant,
  needsVariant,
  nowLook,
  panelLook,
  sensorVariant,
  serverParts,
  stepButtons,
  titled,
  weatherNowVariant,
} from './frame-cards';
import type { CardSize } from './frame-cards';

const server = (size: CardSize) => {
  const parts = serverParts(size);

  if (parts.row) return 'row';

  return parts.details
    ? ['details', parts.foot && 'foot', parts.os && 'os'].filter(Boolean).join(' ')
    : 'meters';
};

const RULES: Record<string, (size: CardSize) => string | number | boolean> = {
  climate: climateVariant,
  sensor: sensorVariant,
  light: lightVariant,
  stepButtons,
  hours: hoursShown,
  hoursUnderChips: (size) => hoursShown({ ...size, cell: CHIPS_CELL }),
  events: eventsVariant,
  titled,
  needs: needsVariant,
  weatherNow: weatherNowVariant,
  camera: cameraVariant,
  server,
};

test('every size rule shows what its cases say, and every rule has cases', () => {
  expect(Object.keys(FRAME_SIZE_CASES).sort()).toEqual(Object.keys(RULES).sort());

  for (const [rule, cases] of Object.entries(FRAME_SIZE_CASES)) {
    for (const [w, h, shows] of cases) {
      expect({ rule, w, h, shows: String(RULES[rule]?.({ w, h })) }).toEqual({ rule, w, h, shows });
    }
  }
});

test("spans a dial in the thermostat's unit", () => {
  expect(dialRange('°C')).toEqual({ min: 10, max: 32 });
  expect(dialRange('°F')).toEqual({ min: 50, max: 90 });
  expect(dialRange(undefined)).toEqual({ min: 50, max: 90 });
});

test("gives the panels over the photos the owner's opacity, the Needs pill a step more", () => {
  expect(panelLook(74, 0)).toEqual({ opacity: 0.74, strong: 0.9, blur: 0 });
  expect(panelLook(0, 12)).toEqual({ opacity: 0, strong: 0.16, blur: 12 });
  expect(panelLook(95, 24)).toEqual({ opacity: 0.95, strong: 1, blur: 24 });
});

test('sizes the weather now by its card: the temperature and readings by what fits', () => {
  expect(nowLook({ w: 6, h: 9 })).toMatchObject({
    sky: 317,
    label: true,
    rain: true,
    temperature: 122,
    readings: 6,
    perRow: 2,
  });

  const short = nowLook({ w: 4, h: 3 });

  expect(short).toMatchObject({ sky: 224, rain: false, readings: 0 });
  expect(short.temperature).toBeLessThanOrEqual(224 - 2 * short.pad);

  expect(nowLook({ w: 4, h: 9 })).toMatchObject({ perRow: 1, readings: 5 });
});

test('timeline block hit testing matches every shared case', () => {
  for (const item of FRAME_TIMELINE_HIT_CASES) {
    expect({
      name: item.name,
      hit: hitTimelineBlock(item.blocks, item.x, item.y, item.width, item.touchWidth, item.maxY),
    }).toEqual({ name: item.name, hit: item.hit });
  }
});
