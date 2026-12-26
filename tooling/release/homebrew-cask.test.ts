import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { visorCask, visorCliCask } from './homebrew-cask';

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

test('the terminal cask gives each computer its own checksum', () => {
  const sums = { 'macos-arm64': SHA, 'linux-arm64': '1'.repeat(64), 'linux-x64': '2'.repeat(64) };
  const cask = visorCliCask({ version: '0.1.0', sha256: sums });

  expect(cask).toMatch(new RegExp(`arm: +"${SHA}"`));
  expect(cask).toMatch(/arm64_linux: +"1{64}"/);
  expect(cask).toMatch(/x86_64_linux: +"2{64}"/);
  expect(cask).toContain('artifact "visor", target: "#{HOMEBREW_PREFIX}/lib/visor"');
  expect(cask).toContain('binary "#{HOMEBREW_PREFIX}/lib/visor/visor"');
  expect(() =>
    visorCliCask({ version: '0.1.0', sha256: { ...sums, 'linux-x64': 'missing' } }),
  ).toThrow('Not a SHA-256');
});

test('the cask asks for the macOS the app is built for', async () => {
  const project = await Bun.file(
    join(import.meta.dir, '../../apps/macos/VisorMac.xcodeproj/project.pbxproj'),
  ).text();

  const targets = project.match(/MACOSX_DEPLOYMENT_TARGET = [\d.]+/g);

  expect(new Set(targets)).toEqual(new Set(['MACOSX_DEPLOYMENT_TARGET = 27.0']));
  expect(visorCask({ version: '0.1.0', sha256: SHA })).toContain('depends_on macos: :golden_gate');
});

test('refuses a version or checksum that would make a broken cask', () => {
  expect(() => visorCask({ version: 'v0.1.0', sha256: SHA })).toThrow('Not a release version');
  expect(() => visorCask({ version: '0.1.0', sha256: 'abc' })).toThrow('Not a SHA-256');
});
