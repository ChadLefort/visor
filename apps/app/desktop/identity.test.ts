import { expect, test } from 'bun:test';

import { BUNDLE_ID, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { SYSTEM_PATH } from './identity';

test("the launcher's copies of the bundle identifier, system PATH and backend match", async () => {
  const [launcher, keeper] = await Promise.all(
    ['./launcher.c', './backend-keeper.h'].map((path) =>
      Bun.file(new URL(path, import.meta.url)).text(),
    ),
  );

  const source = `${keeper}${launcher}`;

  const define = (name: string) => new RegExp(`^#define ${name} "([^"]*)"$`, 'm').exec(source)?.[1];

  expect(define('BUNDLE_ID')).toBe(BUNDLE_ID);
  expect(define('SYSTEM_PATH')).toBe(SYSTEM_PATH);
  expect(define('BACKEND_PROGRAM')).toBe(`Resources/app/${DESKTOP_RUNTIME.daemonProgram}`);
  // Only in the defines, so no literal elsewhere in the launcher slips past this check.
  expect(source.split(BUNDLE_ID)).toHaveLength(2);
  expect(source.split(SYSTEM_PATH)).toHaveLength(2);
});
