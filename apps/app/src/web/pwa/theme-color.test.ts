/** @vitest-environment happy-dom */
import { beforeEach, expect, it } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { followThemeColor, themeColorScript } from './theme-color';

const themeColor = () =>
  document.querySelector('meta[name="theme-color"]')?.getAttribute('content');

beforeEach(() => {
  const meta = document.createElement('meta');
  const sheet = document.createElement('style');

  meta.name = 'theme-color';
  meta.content = '#000000';
  sheet.textContent = ':root { --sidebar-solid: #21252b }';
  document.head.append(meta, sheet);
  restoreAfterTest(() => document.head.replaceChildren());
});

it('follows the colour the page draws its sidebar in', () => {
  followThemeColor();

  expect(themeColor()).toBe('#21252b');
});

it('takes the colour from a caller that knows it', () => {
  followThemeColor('#f8f8f2');

  expect(themeColor()).toBe('#f8f8f2');
});

it('runs on its own in the head', () => {
  new Function(themeColorScript)();

  expect(themeColor()).toBe('#21252b');
});
