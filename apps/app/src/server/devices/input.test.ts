import { expect, test } from 'bun:test';

import { androidMessage, IOS_TAG, iosMessage, parseScreen } from './input';

const decode = (message?: Uint8Array) =>
  message && {
    tag: message[0],
    payload: JSON.parse(new TextDecoder().decode(message.subarray(1))),
  };

test('maps keyboard codes to the HID usages the simulator types', () => {
  const usage = (code: string) =>
    decode(iosMessage({ type: 'key', phase: 'down', code, key: code }))?.payload.usage;

  expect(usage('KeyA')).toBe(0x04);
  expect(usage('KeyZ')).toBe(0x1d);
  expect(usage('Digit1')).toBe(0x1e);
  expect(usage('Digit0')).toBe(0x27);
  expect(usage('ShiftLeft')).toBe(0xe1);
  expect(usage('F13')).toBeUndefined();
});

test('sends simulator touches, keys, buttons and rotation as serve-sim tags them', () => {
  expect(decode(iosMessage({ type: 'touch', phase: 'begin', x: 0.25, y: 0.5 }))).toEqual({
    tag: IOS_TAG.touch,
    payload: { type: 'begin', x: 0.25, y: 0.5 },
  });
  expect(decode(iosMessage({ type: 'key', phase: 'down', code: 'KeyW', key: 'w' }))).toEqual({
    tag: IOS_TAG.key,
    payload: { type: 'down', usage: 0x1a },
  });
  expect(iosMessage({ type: 'key', phase: 'down', code: 'F13', key: 'F13' })).toBeUndefined();
  expect(decode(iosMessage({ type: 'button', button: 'app-switcher' }))?.payload).toEqual({
    button: 'app_switcher',
  });
  expect(
    decode(iosMessage({ type: 'rotate' }, { width: 1206, height: 2622, orientation: 'portrait' }))
      ?.payload,
  ).toEqual({ orientation: 'landscape_left' });
});

test('maps a touch on a rotated picture back onto the portrait framebuffer', () => {
  const screen = { width: 1206, height: 2622, orientation: 'landscape_left' as const };

  expect(
    decode(iosMessage({ type: 'touch', phase: 'end', x: 0.2, y: 0.9 }, screen))?.payload,
  ).toEqual({
    type: 'end',
    x: 0.9,
    y: 0.8,
  });
});

test('sends emulator input as serve-emu JSON', () => {
  expect(androidMessage({ type: 'touch', phase: 'move', x: 0.1, y: 0.2 })).toBe(
    '{"type":"touch","action":"move","x":0.1,"y":0.2}',
  );
  expect(androidMessage({ type: 'key', phase: 'down', code: 'KeyA', key: 'a' })).toBe(
    '{"type":"text","text":"a"}',
  );
  expect(androidMessage({ type: 'key', phase: 'down', code: 'Enter', key: 'Enter' })).toBe(
    '{"type":"key","keycode":66}',
  );
  expect(androidMessage({ type: 'key', phase: 'down', code: 'Escape', key: 'Escape' })).toBe(
    '{"type":"back"}',
  );
  expect(androidMessage({ type: 'key', phase: 'up', code: 'KeyA', key: 'a' })).toBeUndefined();
  expect(androidMessage({ type: 'button', button: 'lock' })).toBe('{"type":"power"}');
  expect(androidMessage({ type: 'rotate' })).toBeUndefined();
});

test('keeps only screen reports that name a known orientation', () => {
  expect(parseScreen({ width: 1, height: 2, orientation: 'portrait', extra: true })).toEqual({
    width: 1,
    height: 2,
    orientation: 'portrait',
  });
  expect(parseScreen({ width: 1, height: 2, orientation: 'sideways' })).toBeUndefined();
});
