import { expect, test } from 'bun:test';

import { frameReturnPath } from './return-path';

const ORIGIN = 'https://visor.example.test';
const read = (value: string) => frameReturnPath(`?return=${encodeURIComponent(value)}`, ORIGIN);

test("returns to the frame's page on this origin after signing in", () => {
  expect(read('/frame/')).toBe('/frame/');
  expect(read('/frame/camera/camera.door?x=1#top')).toBe('/frame/camera/camera.door?x=1#top');
});

test('ignores every other place, so it is never an open redirect', () => {
  for (const value of [
    '//evil.example',
    '//evil.example/frame/',
    'https://evil.example/frame/',
    `${ORIGIN}/frame/`,
    String.raw`/\evil`,
    '/settings',
    '/frame',
    '/framework/',
    '/frame/../settings',
    'javascript:alert(1)',
    'frame/',
    '',
  ]) {
    expect(read(value)).toBeUndefined();
  }

  expect(frameReturnPath('', ORIGIN)).toBeUndefined();
  expect(frameReturnPath('?other=/frame/', ORIGIN)).toBeUndefined();
});
