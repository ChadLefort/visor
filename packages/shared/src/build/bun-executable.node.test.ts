import { expect, test } from 'bun:test';

import { bunExecutable, compiledBackend, compiledBackendArguments } from './bun-executable.node';

test('a backend run by Bun runs scripts with that Bun', () => {
  expect(
    bunExecutable('/repo/apps/app/src/server/local-backend/daemon.ts', '/opt/bun/bin/bun'),
  ).toBe('/opt/bun/bin/bun');
});

test('a compiled backend runs scripts with the Bun beside it, not with itself', () => {
  expect(bunExecutable('/$bunfs/root/backend', '/Applications/Visor.app/Contents/MacOS/bun')).toBe(
    '/Applications/Visor.app/Contents/MacOS/bun',
  );

  expect(bunExecutable('/$bunfs/root/backend', '/repo/apps/app/dist/server/visor-backend')).toBe(
    '/repo/apps/app/dist/server/bun',
  );
});

test('a terminal download started at login runs scripts with its Bun, off the folder Visor is in', () => {
  expect(
    bunExecutable(
      '/opt/homebrew/lib/visor/apps/app/src/server/local-backend/daemon.ts',
      '/opt/homebrew/lib/visor/bin/Visor',
    ),
  ).toBe('/opt/homebrew/lib/visor/bun');
});

test("a compiled backend's file is the app's program beside its Bun, or a checkout's own executable", () => {
  expect(compiledBackend('/Applications/Visor.app/Contents/MacOS/bun')).toBe(
    '/Applications/Visor.app/Contents/Resources/app/server/visor-backend.aot',
  );
  expect(compiledBackend('/opt/visor-desktop/bin/bun')).toBe(
    '/opt/visor-desktop/Resources/app/server/visor-backend.aot',
  );
  expect(compiledBackend('/repo/apps/app/dist/server/visor-backend')).toBe(
    '/repo/apps/app/dist/server/visor-backend',
  );
});

test("a compiled backend that starts itself again names the app's program, and a checkout's needs nothing", () => {
  expect(compiledBackendArguments('/Applications/Visor.app/Contents/MacOS/bun')).toEqual([
    '--aot-program-file',
    '/Applications/Visor.app/Contents/Resources/app/server/visor-backend.aot',
  ]);
  expect(compiledBackendArguments('/repo/apps/app/dist/server/visor-backend')).toEqual([]);
});
