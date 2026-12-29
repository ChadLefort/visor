import { setSystemTime } from 'bun:test';
import { join } from 'node:path';

import eyePixelCases from '@visor/brand/dither/eye-pixels.fixtures.json';
import talkEyeCases from '@visor/brand/talk-eye/talk-eye.fixtures.json';
import { cardPixels, DIAL_PLAN_CASES } from '@visor/frame-shared/devices/dial';
import { DIAL_TEXT_CASES } from '@visor/frame-shared/devices/dial-text';
import {
  FRAME_CLIMATE_CASES,
  FRAME_HUMANIZE_CASES,
  FRAME_STATE_TEXT_CASES,
} from '@visor/frame-shared/devices/entity-text';
import {
  FRAME_DUE_CASES,
  FRAME_DURATION_CASES,
  FRAME_READING_CASES,
  FRAME_TIME_CASES,
} from '@visor/frame-shared/devices/format';
import { FRAME_LIGHT_CASES, FRAME_LIGHT_STEP_CASES } from '@visor/frame-shared/devices/lights';
import { FRAME_SIZE_CASES, FRAME_TIMELINE_HIT_CASES } from '@visor/frame-shared/layout/cards';
import { FRAME_CENTER_CASES, FRAME_PACK_CASES } from '@visor/frame-shared/layout/layout';
import { FRAME_SUN_CASES } from '@visor/frame-shared/weather/conditions';
import {
  FRAME_FIT_CASES,
  FRAME_LIGHT_STEPS,
  FRAME_NIGHT_CASES,
  FRAME_NIGHT_OFFSET_CASES,
} from '@visor/frame-shared/wire/frame';
import { FRAME_CAMERA_EVENT_CASES } from '@visor/frame/src/camera/ring.ts';
import { FRAME_TILT_CASES } from '@visor/frame/src/home/covers.ts';
import {
  COVER_WORDS_CASES,
  DEVICE_VIEW_CASES,
  FAN_STATUS_CASES,
  POSITION_TEXT_CASES,
  SPEEDS_FIT_CASES,
} from '@visor/frame/src/home/device-cases.ts';
import { FRAME_FAN_SPEED_CASES } from '@visor/frame/src/home/fans.ts';
import {
  GROUP_CALL_CASES,
  MEDIA_LINE_CASES,
  MEDIA_POSITION_CASES,
  PLAY_ON_CASES,
  TRACK_TIME_CASES,
} from '@visor/frame/src/home/media-cases.ts';
import { FRAME_SENSOR_SCALE_CASES } from '@visor/frame/src/home/sensor-graph.ts';
import {
  FRAME_UPKEEP_FACT_CASES,
  FRAME_UPKEEP_PART_CASES,
  FRAME_UPKEEP_TEXT_CASES,
  FRAME_VACUUM_OPTION_CASES,
  FRAME_VACUUM_SHOWN_OPTIONS_CASES,
  FRAME_VACUUM_STATUS_CASES,
} from '@visor/frame/src/home/vacuum-text.ts';
import { FRAME_SHUFFLE_CASES } from '@visor/frame/src/idle/shuffle.ts';
import { DERIVED_CASES } from '@visor/frame/src/theme/derived-cases.ts';
import { QR_CASES } from '@visor/frame/src/today/qr-cases.ts';
import {
  FRAME_COMPASS_CASES,
  FRAME_MEASURE_CASES,
  FRAME_RAIN_CASES,
  FRAME_UV_CASES,
  FRAME_WEEK_CASES,
  FRAME_WIND_CASES,
} from '@visor/frame/src/weather/hours.ts';
import beszelFormatCases from '@visor/shared/integrations/beszel-format.fixtures.json';

const out = process.argv[2];

if (!out) throw new Error('Usage: bun tools/test-resources.ts <output directory>');

const said = <T>(cases: readonly (readonly [of: T, shows: string])[]) =>
  cases.map(([of, shows]) => ({ of, shows }));

const cases = {
  beszel: beszelFormatCases,
  cameraEvent: FRAME_CAMERA_EVENT_CASES,
  center: FRAME_CENTER_CASES,
  climate: FRAME_CLIMATE_CASES,
  compass: said(FRAME_COMPASS_CASES),
  coverWords: COVER_WORDS_CASES,
  derived: DERIVED_CASES,
  deviceView: DEVICE_VIEW_CASES,
  dialPlan: DIAL_PLAN_CASES.map(({ size, scale, footer, shows }) => ({
    ...cardPixels(size, scale),
    scale,
    footer,
    shows,
  })),
  dialText: DIAL_TEXT_CASES,
  due: FRAME_DUE_CASES,
  duration: FRAME_DURATION_CASES,
  eyePixels: eyePixelCases,
  fanSpeed: FRAME_FAN_SPEED_CASES,
  fanStatus: FAN_STATUS_CASES,
  fit: FRAME_FIT_CASES,
  groupCall: GROUP_CALL_CASES,
  humanize: said(FRAME_HUMANIZE_CASES),
  light: FRAME_LIGHT_CASES,
  lightDrag: FRAME_LIGHT_STEP_CASES.drag.map((item) => ({ steps: FRAME_LIGHT_STEPS, ...item })),
  lightLit: FRAME_LIGHT_STEP_CASES.lit.map((item) => ({ steps: FRAME_LIGHT_STEPS, ...item })),
  lightTap: FRAME_LIGHT_STEP_CASES.tap.map((item) => ({ steps: FRAME_LIGHT_STEPS, ...item })),
  measure: FRAME_MEASURE_CASES,
  mediaLine: MEDIA_LINE_CASES,
  mediaPosition: MEDIA_POSITION_CASES,
  night: FRAME_NIGHT_CASES,
  nightOffset: FRAME_NIGHT_OFFSET_CASES,
  pack: FRAME_PACK_CASES,
  playOn: PLAY_ON_CASES.map((item) => ({
    ...item,
    shows: item.shows.map(([id, on]) => ({ id, on })),
  })),
  positionText: POSITION_TEXT_CASES,
  qr: QR_CASES,
  rain: FRAME_RAIN_CASES,
  reading: FRAME_READING_CASES,
  sensorScale: FRAME_SENSOR_SCALE_CASES,
  shuffle: FRAME_SHUFFLE_CASES,
  size: Object.entries(FRAME_SIZE_CASES).flatMap(([rule, sizes]) =>
    sizes.map(([w, h, shows]) => ({ rule, w, h, shows })),
  ),
  speedsFit: SPEEDS_FIT_CASES,
  stateText: FRAME_STATE_TEXT_CASES,
  sun: FRAME_SUN_CASES,
  talkEye: talkEyeCases,
  tilt: FRAME_TILT_CASES,
  time: FRAME_TIME_CASES,
  timelineHit: FRAME_TIMELINE_HIT_CASES,
  trackTime: TRACK_TIME_CASES,
  upkeepFact: FRAME_UPKEEP_FACT_CASES,
  upkeepLength: said(FRAME_UPKEEP_TEXT_CASES.length),
  upkeepPart: FRAME_UPKEEP_PART_CASES,
  upkeepSpan: FRAME_UPKEEP_TEXT_CASES.span,
  upkeepTotal: FRAME_UPKEEP_TEXT_CASES.total,
  uv: said(FRAME_UV_CASES),
  vacuumOption: said(FRAME_VACUUM_OPTION_CASES),
  vacuumShownOptions: FRAME_VACUUM_SHOWN_OPTIONS_CASES,
  vacuumStatus: FRAME_VACUUM_STATUS_CASES,
  week: FRAME_WEEK_CASES.map(({ shows, ...item }) => ({
    ...item,
    shows: shows && { ...shows, rows: shows.rows.map(([low, high]) => ({ low, high })) },
  })),
  wind: FRAME_WIND_CASES,
};

const NOW = Date.UTC(2026, 10, 12, 15);

// oxlint-disable-next-line visor/comments -- the fixtures read the clock and the zone as they load
// The fixtures take their day keys from the local date, so they load in UTC, at one instant.
process.env.TZ = 'UTC';
setSystemTime(NOW);

const { fixtureCalendar, fixtureChat, fixtureSections, fixtureTheme } =
  await import('@visor/frame/src/testing/sections.fixture');

const sections: Record<string, unknown> = {
  ...fixtureSections(NOW),
  theme: fixtureTheme('one-dark'),
  chat: fixtureChat(),
  calendar: fixtureCalendar(NOW, 'UTC'),
};

await Bun.write(join(out, 'cases.json'), JSON.stringify(cases));

for (const [name, value] of Object.entries(sections)) {
  await Bun.write(join(out, 'sections', `${name}.json`), JSON.stringify(value));
}
