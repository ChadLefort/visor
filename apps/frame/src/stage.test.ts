import { afterEach, expect, it } from 'bun:test';

import { fitStage, isKiosk } from './stage';

const realUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent') ?? {};

const browsingAs = (userAgent: string) =>
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });

afterEach(() => {
  Object.defineProperty(navigator, 'userAgent', realUserAgent);
  Reflect.deleteProperty(globalThis, 'window');
});

it('fits the 1280 by 800 stage whole into any window, centered, as the window resizes', () => {
  const stage = { style: { transform: '' } };
  let resized = () => {};

  const view = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (_: string, listener: () => void) => {
      resized = listener;
    },
  };

  const resize = (width: number, height: number) => {
    view.innerWidth = width;
    view.innerHeight = height;
    resized();
  };

  Object.defineProperty(globalThis, 'window', { value: view, configurable: true });
  fitStage(stage as HTMLElement);
  expect(stage.style.transform).toBe('');

  resize(1920, 1080);
  expect(stage.style.transform).toBe('translate(96px, 0px) scale(1.35)');
  resize(1024, 768);
  expect(stage.style.transform).toBe('translate(0px, 64px) scale(0.8)');
  resize(390, 844);
  expect(stage.style.transform).toBe('translate(0px, 300px) scale(0.3046875)');
  resize(1280, 800);
  expect(stage.style.transform).toBe('');
});

it("tells a frame's kiosk by its WebView", () => {
  browsingAs(
    'Mozilla/5.0 (Linux; Android 6.0.1; PF1007L; wv) AppleWebKit/537.36 Chrome/106.0.5249.126',
  );
  expect(isKiosk()).toBe(true);

  browsingAs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0');
  expect(isKiosk()).toBe(false);
});
