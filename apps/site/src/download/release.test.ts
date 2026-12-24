import { expect, test } from 'bun:test';

import { LATEST_RELEASE } from '../links';
import { downloadsFor } from './release.fixture';

const asset = (name: string) => ({ name, browser_download_url: `https://example.test/${name}` });

test('picks the file for each package, never a checksum', async () => {
  const assets = [
    'Visor-Native-0.3.0.dmg.sha256',
    'Visor-Native-0.3.0.dmg',
    'visor-desktop_0.3.0_amd64.deb',
    'visor-desktop-0.3.0-1.x86_64.rpm',
    'visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
    'Visor-Terminal-0.3.0-macos-arm64.tar.gz',
    'Visor-Terminal-0.3.0-linux-x64.tar.gz.sha256',
    'Visor-Terminal-0.3.0-linux-x64.tar.gz',
    'Visor-Terminal-0.3.0-linux-arm64.tar.gz',
  ].map(asset);

  expect(await downloadsFor(assets)).toEqual({
    mac: 'https://example.test/Visor-Native-0.3.0.dmg',
    deb: 'https://example.test/visor-desktop_0.3.0_amd64.deb',
    rpm: 'https://example.test/visor-desktop-0.3.0-1.x86_64.rpm',
    arch: 'https://example.test/visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
    terminalMac: 'https://example.test/Visor-Terminal-0.3.0-macos-arm64.tar.gz',
    terminalX64: 'https://example.test/Visor-Terminal-0.3.0-linux-x64.tar.gz',
    terminalArm64: 'https://example.test/Visor-Terminal-0.3.0-linux-arm64.tar.gz',
  });
});

test('a package the release lacks falls back to the release page', async () => {
  expect((await downloadsFor([asset('Visor-Native-1.0.0.dmg')])).deb).toBe(LATEST_RELEASE);
});
