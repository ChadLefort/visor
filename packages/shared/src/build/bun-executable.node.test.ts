import { expect, test } from 'bun:test';

import { bunExecutable } from './bun-executable.node';

test('a backend run by Bun runs scripts with that Bun', () => {
  expect(
    bunExecutable('/repo/apps/app/src/server/local-backend/daemon.ts', '/opt/bun/bin/bun'),
  ).toBe('/opt/bun/bin/bun');
});

test('a compiled backend runs scripts with the Bun beside it, not with itself', () => {
  expect(
    bunExecutable('/$bunfs/root/backend', '/Applications/Visor.app/Contents/MacOS/visor-backend'),
  ).toBe('/Applications/Visor.app/Contents/MacOS/bun');

  expect(bunExecutable('/$bunfs/root/backend', '/repo/apps/app/dist/server/visor-backend')).toBe(
    '/repo/apps/app/dist/server/bun',
  );
});
