import { afterEach, expect, it } from 'bun:test';

import { isKiosk, stageFit } from './stage';

it('fits the 1280 by 800 stage whole into any window, centered', () => {
  expect(stageFit(1280, 800)).toEqual({ scale: 1, x: 0, y: 0 });
  expect(stageFit(1920, 1080)).toEqual({ scale: 1.35, x: 96, y: 0 });
  expect(stageFit(1024, 768)).toEqual({ scale: 0.8, x: 0, y: 64 });
  expect(stageFit(390, 844)).toEqual({ scale: 0.3046875, x: 0, y: 300 });
});

const realUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent') ?? {};

const browsingAs = (userAgent: string) =>
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });

afterEach(() => {
  Object.defineProperty(navigator, 'userAgent', realUserAgent);
});

it("tells a frame's kiosk by its WebView", () => {
  browsingAs(
    'Mozilla/5.0 (Linux; Android 6.0.1; PF1007L; wv) AppleWebKit/537.36 Chrome/106.0.5249.126',
  );
  expect(isKiosk()).toBe(true);

  browsingAs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0');
  expect(isKiosk()).toBe(false);
});
