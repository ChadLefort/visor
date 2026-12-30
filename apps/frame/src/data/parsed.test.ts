import { expect, test } from 'bun:test';

import { FrameRingSchema } from '@visor/frame-shared/wire/camera';

import { parsed } from './parsed';

test('reads JSON that fits its schema and drops what does not', () => {
  const ring = { camera: 'camera.front_gate_doorbell', at: '2026-11-12T20:00:00.000Z' };

  expect(parsed(FrameRingSchema, JSON.stringify(ring))).toEqual(ring);
  expect(parsed(FrameRingSchema, '{"camera":"light.porch","at":"x"}')).toBeUndefined();
  expect(parsed(FrameRingSchema, 'not json')).toBeUndefined();
});
