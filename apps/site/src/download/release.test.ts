import { expect, test } from 'bun:test';

import { LATEST_RELEASE } from '../links';
import { pickDownloads } from './release';

const asset = (name: string) => ({ name, browser_download_url: `https://example.test/${name}` });

test('picks the file for each package, never a checksum', () => {
  const assets = [
    'Visor-0.3.0.dmg.sha256',
    'Visor-0.3.0.dmg',
    'visor-desktop_0.3.0_amd64.deb',
    'visor-desktop-0.3.0-1.x86_64.rpm',
    'visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
  ].map(asset);

  expect(pickDownloads('v0.3.0', assets)).toEqual({
    tag: 'v0.3.0',
    mac: 'https://example.test/Visor-0.3.0.dmg',
    deb: 'https://example.test/visor-desktop_0.3.0_amd64.deb',
    rpm: 'https://example.test/visor-desktop-0.3.0-1.x86_64.rpm',
    arch: 'https://example.test/visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
  });
});

// The latest published release still carries Team files beside the plain ones, listed first here.
test('skips the Team files an older release carries, wherever they come in the list', () => {
  const assets = [
    'Visor-Team-0.3.0.dmg',
    'visor-desktop-team_0.3.0_amd64.deb',
    'visor-desktop-team-0.3.0-1.x86_64.rpm',
    'visor-desktop-team-0.3.0-1-x86_64.pkg.tar.zst',
    'Visor-0.3.0.dmg',
    'visor-desktop_0.3.0_amd64.deb',
    'visor-desktop-0.3.0-1.x86_64.rpm',
    'visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
  ].map(asset);

  expect(pickDownloads('v0.3.0', assets)).toEqual({
    tag: 'v0.3.0',
    mac: 'https://example.test/Visor-0.3.0.dmg',
    deb: 'https://example.test/visor-desktop_0.3.0_amd64.deb',
    rpm: 'https://example.test/visor-desktop-0.3.0-1.x86_64.rpm',
    arch: 'https://example.test/visor-desktop-0.3.0-1-x86_64.pkg.tar.zst',
  });
});

test('a package the release lacks falls back to the release page', () => {
  expect(pickDownloads('v1.0.0', [asset('Visor-1.0.0.dmg')]).deb).toBe(LATEST_RELEASE);
});
