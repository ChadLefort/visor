import { expect, test } from 'bun:test';

import { BUNDLE_ID, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { SYSTEM_PATH } from './identity';

test("the launcher's copies of the bundle identifier, system PATH and backend match", async () => {
  const launcher = await Bun.file(new URL('./launcher.c', import.meta.url)).text();

  const define = (name: string) =>
    new RegExp(`^#define ${name} "([^"]*)"$`, 'm').exec(launcher)?.[1];

  expect(define('BUNDLE_ID')).toBe(BUNDLE_ID);
  expect(define('SYSTEM_PATH')).toBe(SYSTEM_PATH);
  expect(define('BACKEND_PROGRAM')).toBe(`Resources/app/${DESKTOP_RUNTIME.daemonProgram}`);
  // Only in the defines, so no literal elsewhere in the launcher slips past this check.
  expect(launcher.split(BUNDLE_ID)).toHaveLength(2);
  expect(launcher.split(SYSTEM_PATH)).toHaveLength(2);
});
