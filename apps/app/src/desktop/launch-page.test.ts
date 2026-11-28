import { expect, test } from 'bun:test';

import { INTRO_MS, SCAN_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import { DEFAULT_LAUNCH_COLORS } from '@visor/shared/appearance/launch-colors';

import { introEyeKeyframes } from '@/web/pwa/launch-intro';

import { launchPage } from './launch-page';

const page = launchPage(DEFAULT_LAUNCH_COLORS);

// The window shows it before the backend answers, so it may do nothing but draw.
test('the launch page runs no script and loads nothing', () => {
  expect(page).not.toContain('<script');
  expect(page).not.toMatch(/\son\w+=/);
  expect(page).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
  expect(page).not.toMatch(/(?:src|href)=/);
});

// The app's page carries the intro on from where this left it, so both play the same look.
test("it plays the app's intro, then the loader's scan, on the launch background", () => {
  const eye = introEyeKeyframes('launch-eye');

  expect(page).toContain(eye);
  expect(page).toContain(`launch-eye ${INTRO_MS}ms step-end both`);
  expect(page).toContain(`launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite`);
  expect(page).toContain(`background:${LAUNCH_BACKGROUND}`);
  expect(page).toContain('@media (prefers-reduced-motion: no-preference){');
});

// A light theme opens light, so the window never shows One Dark before the app's own loader.
test("it opens in the colors the theme was last drawn in, the mascot's eye in its accent", () => {
  const light = launchPage({ background: '#f4f5f8', accent: '#7c3aed' });

  expect(light).toContain('background:#f4f5f8');
  expect(light).toContain('color-mix(in srgb, #7c3aed 18%, transparent)');
  expect(light).not.toContain(LAUNCH_BACKGROUND);
});
