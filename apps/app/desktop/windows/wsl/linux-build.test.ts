import { expect, test } from 'bun:test';

import { buildFolder, LinuxBuildSchema, outdatedBuilds } from './linux-build';

const sha256 = { x64: 'a'.repeat(64), arm64: 'b'.repeat(64) };

test('older copies and another build of the same version are outdated, newer ones are not', () => {
  const own = buildFolder({ version: '0.10.0', sha256 }, 'x64');
  const older = ['0.9.1-cccccccccccc', '0.10.0-beta.1-cccccccccccc', '0.10.0-cccccccccccc'];

  expect(
    outdatedBuilds([own, ...older, '0.10.1-cccccccccccc', '1.0.0-cccccccccccc', 'notes'], own),
  ).toEqual(older);
});

test('a version that would leave its folder is refused', () => {
  expect(LinuxBuildSchema.safeParse({ version: '0.1.1', sha256 }).success).toBe(true);

  for (const version of ['../../x', '0.1', '0.1.1/x', '0.1.1\n']) {
    expect(LinuxBuildSchema.safeParse({ version, sha256 }).success).toBe(false);
  }
});
