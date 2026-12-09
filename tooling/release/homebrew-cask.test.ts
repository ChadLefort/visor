import { expect, test } from 'bun:test';

import { visorCask } from './homebrew-cask';

const SHA = 'd9116f63d71fbf4974a5a95b83aee6dd7476d6c8a22fed90a39e3e5ca4d26e90';

test("the cask pins the release's version and checksum, for Apple silicon", () => {
  const cask = visorCask({ version: '0.1.0', sha256: SHA });

  expect(cask).toContain('version "0.1.0"');
  expect(cask).toContain(`sha256 "${SHA}"`);
  expect(cask).toContain(
    'url "https://github.com/ChadLefort/visor/releases/download/v#{version}/Visor-#{version}.dmg"',
  );
  expect(cask).toContain('depends_on arch: :arm64');
  expect(cask).toContain('app "Visor.app"');
});

test('refuses a version or checksum that would make a broken cask', () => {
  expect(() => visorCask({ version: 'v0.1.0', sha256: SHA })).toThrow('Not a release version');
  expect(() => visorCask({ version: '0.1.0', sha256: 'abc' })).toThrow('Not a SHA-256');
});
