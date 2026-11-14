import { expect, test } from 'bun:test';

import { INTRO_MS, SCAN_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';

import { introEyeKeyframes } from '@/web/pwa/launch-intro';

import { LAUNCH_PAGE } from './launch-page';

// The window shows it before the backend answers, so it may do nothing but draw.
test('the launch page runs no script and loads nothing', () => {
  expect(LAUNCH_PAGE).not.toContain('<script');
  expect(LAUNCH_PAGE).not.toMatch(/\son\w+=/);
  expect(LAUNCH_PAGE).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
  expect(LAUNCH_PAGE).not.toMatch(/(?:src|href)=/);
});

// The app's page carries the intro on from where this left it, so both play the same look.
test("it plays the app's intro, then the loader's scan, on the launch background", () => {
  const eye = introEyeKeyframes('launch-eye');

  expect(LAUNCH_PAGE).toContain(eye);
  expect(LAUNCH_PAGE).toContain(`launch-eye ${INTRO_MS}ms step-end both`);
  expect(LAUNCH_PAGE).toContain(`launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite`);
  expect(LAUNCH_PAGE).toContain(`background:${LAUNCH_BACKGROUND}`);
  expect(LAUNCH_PAGE).toContain('@media (prefers-reduced-motion: no-preference){');
});
