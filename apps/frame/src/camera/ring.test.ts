import { describe, expect, test } from 'bun:test';

import { cameraVariant } from '@visor/frame-shared/layout/cards';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type { FrameLayout } from '@visor/frame-shared/wire/frame';

import { cameraLabel, lastEvent, parseRing } from './ring';

const DOOR = 'camera.front_gate_doorbell';

const layoutWith = (
  card: Partial<FrameLayout['tabs'][number]['pages'][number]['cards'][number]>,
): FrameLayout => ({
  ...DEFAULT_FRAME_LAYOUT,
  tabs: [
    {
      id: 'home',
      title: 'Home',
      areaChips: false,
      pages: [
        { cards: [{ id: 'door', kind: 'camera', entity: DOOR, x: 0, y: 1, w: 4, h: 3, ...card }] },
      ],
    },
  ],
});

describe('doorbell rings', () => {
  test('reads a ring event and drops what is not one', () => {
    expect(parseRing(`{"camera":"${DOOR}","at":"2026-11-12T20:00:00.000Z"}`)).toEqual({
      camera: DOOR,
      at: '2026-11-12T20:00:00.000Z',
    });
    expect(parseRing('{"camera":"light.porch","at":"x"}')).toBeUndefined();
    expect(parseRing('not json')).toBeUndefined();
  });

  test("names a camera by its card's title and icon, else Home Assistant's name and video", () => {
    const cameras = [{ id: DOOR, name: 'Front Gate Doorbell' }];

    expect(cameraLabel(DOOR, layoutWith({ title: 'Porch', icon: 'bell' }), cameras)).toEqual({
      title: 'Porch',
      icon: 'bell',
    });
    expect(cameraLabel(DOOR, layoutWith({}), cameras)).toEqual({
      title: 'Front Gate Doorbell',
      icon: 'video',
    });
    expect(cameraLabel(DOOR, layoutWith({}), undefined).title).toBe('Front door');
  });

  test('picks the later of the last ring and motion', () => {
    const ring = '2026-11-12T19:00:00.000Z';
    const motion = '2026-11-12T19:30:00.000Z';

    expect(lastEvent({ id: DOOR, name: 'Door', ring, motion })).toEqual({
      kind: 'motion',
      at: new Date(motion),
    });
    expect(lastEvent({ id: DOOR, name: 'Door', ring })).toEqual({
      kind: 'ring',
      at: new Date(ring),
    });
    expect(lastEvent({ id: DOOR, name: 'Door' })).toBeUndefined();
    expect(lastEvent(undefined)).toBeUndefined();
  });

  test('shows live video from 4 by 3', () => {
    expect(cameraVariant({ w: 4, h: 3 })).toBe('live');
    expect(cameraVariant({ w: 3, h: 6 })).toBe('small');
    expect(cameraVariant({ w: 8, h: 2 })).toBe('small');
  });
});
