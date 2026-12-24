import { expect, test } from 'bun:test';

import { INTRO_MS, SCAN_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';

import { introEyeKeyframes } from '~/web/pwa/launch-intro';

import { DEFAULT_LAUNCH_COLORS } from './launch-colors-schema';
import { launchPage } from './launch-page';

const page = launchPage(DEFAULT_LAUNCH_COLORS);

test('the launch page runs no script and loads nothing', () => {
  expect(page).not.toContain('<script');
  expect(page).not.toMatch(/\son\w+=/);
  expect(page).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
  expect(page).not.toMatch(/(?:src|href)=/);
});

test("it plays the app's intro, then the loader's scan, on the launch background", () => {
  const eye = introEyeKeyframes('launch-eye');

  expect(page).toContain(eye);
  expect(page).toContain(`launch-eye ${INTRO_MS}ms step-end both`);
  expect(page).toContain(`launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite`);
  expect(page).toContain(`background:${LAUNCH_BACKGROUND}`);
  expect(page).toContain('@media (prefers-reduced-motion: no-preference){');
});

const LIGHT = { background: '#f4f5f8', text: '#1f2328', dim: '#8c959f', accent: '#7c3aed' };

test("it opens in the colors the theme was last drawn in, the mascot's eye in its accent", () => {
  const light = launchPage({ ...LIGHT, dots: true });

  expect(light).toContain('background:#f4f5f8');
  expect(light).toContain('stroke="rgb(124,58,237)"');
  expect(light).not.toContain(LAUNCH_BACKGROUND);
});

test('the dots are there from the first paint, and a plain background has none', () => {
  expect(page).toContain('<svg class="dots"');
  expect(page).toContain('<svg class="glow"');
  expect(launchPage({ ...LIGHT, dots: false }).match(/<svg/g)).toHaveLength(1);
});
