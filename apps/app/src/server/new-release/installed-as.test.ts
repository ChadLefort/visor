import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeGithub } from '@visor/shared/build/github.fixture';

import { fromHomebrew } from './homebrew';
import type { Install } from './install';
import { installedAs } from './installed-as';
import { fromLinuxPackage } from './linux-package';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const temporary = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-installed-as-'));

  roots.push(root);

  return root;
};

const APP = '/Applications/Visor.app/Contents/MacOS/bun';

test('a terminal download from Homebrew names its own cask, and moves what runs to the new one', async () => {
  const prefix = await temporary();
  const program = join(prefix, 'lib/visor/bun');

  expect(fromHomebrew('0.1.0', { program })).toBeUndefined();

  await mkdir(join(prefix, 'Caskroom/visor-cli/0.1.0'), { recursive: true });

  expect(fromHomebrew('0.1.0', { program })?.command?.('0.2.0')).toBe(
    'brew upgrade --cask visor-cli && visor durable start',
  );
});

test('the brew command comes only with the app Homebrew installed at this version', async () => {
  const prefix = await temporary();

  await mkdir(join(prefix, 'Caskroom/visor/0.1.0'), { recursive: true });

  expect(fromHomebrew('0.1.0', { program: APP, prefix })?.command?.('0.2.0')).toBe(
    'brew upgrade --cask visor',
  );
  expect(fromHomebrew('0.2.0', { program: APP, prefix })).toBeUndefined();
  expect(
    fromHomebrew('0.1.0', { program: '/home/owner/.local/share/visor/bun', prefix }),
  ).toBeUndefined();
});

const DMG = 'https://github.com/ChadLefort/visor/releases/download/v0.2.0/Visor-0.2.0.dmg';

const withBrew = async (offered: string, refuses = '') => {
  const prefix = await temporary();
  const log = join(prefix, 'asked');
  const brew = join(prefix, 'bin/brew');

  await mkdir(join(prefix, 'Caskroom/visor/0.1.0'), { recursive: true });
  await Bun.write(
    brew,
    `#!/bin/sh
echo "$@" >> '${log}'
[ "$1" = "${refuses}" ] && echo "Error: no $1 today" >&2 && exit 1
[ "$1" = info ] && echo '{"formulae":[],"casks":[{"token":"visor","version":"${offered}","url":"${DMG}"}]}'
[ "$1" = --cache ] && echo '${prefix}/cache'
[ "$1" = fetch ] && until [ -e '${prefix}/seen' ]; do sleep 0.05; done
exit 0
`,
  );
  await chmod(brew, 0o755);

  const asked = async () => (await Bun.file(log).text()).trim().split('\n');
  const { download } = fakeGithub('0.2.0', { 'Visor-0.2.0.dmg': 'x'.repeat(200) });
  const installed = fromHomebrew('0.1.0', { program: APP, prefix, download });
  const swaps: Install[] = [];
  const steps: string[] = [];
  const incomplete = `${new Bun.CryptoHasher('sha256').update(DMG).digest('hex')}.incomplete`;

  await Bun.write(join(prefix, 'cache/downloads', incomplete), 'x'.repeat(86));

  const report = async (step: string, percent?: number) => {
    steps.push([step, percent].join(' ').trim());

    if (percent !== undefined) await Bun.write(join(prefix, 'seen'), '');
  };

  const update = () =>
    installed?.updateItself?.('0.2.0', {
      report: (step, percent) => void report(step, percent),
      swap: (install) => swaps.push(install),
    });

  return { asked, steps, swaps, update };
};

test('Homebrew downloads while Visor runs, and upgrades only once it has stopped', async () => {
  const { asked, steps, swaps, update } = await withBrew('0.2.0');

  await update();
  expect(steps).toEqual(['downloading', 'downloading 43']);

  const ready = [
    'update --quiet',
    'info --cask --json=v2 chadlefort/visor/visor',
    '--cache',
    'fetch --cask chadlefort/visor/visor',
  ];

  expect(await asked()).toEqual(ready);
  expect(swaps).toHaveLength(1);

  await swaps[0]?.();
  expect(await asked()).toEqual([...ready, 'upgrade --cask chadlefort/visor/visor']);
});

test('a cask that is behind the release, or a brew that fails, leaves Visor as it is', async () => {
  const behind = await withBrew('0.1.0');

  await expect(behind.update()).rejects.toThrow('Homebrew doesn’t have 0.2.0 yet');
  expect(behind.swaps).toHaveLength(0);

  const failing = await withBrew('0.2.0', 'fetch');

  await expect(failing.update()).rejects.toThrow(
    'Homebrew couldn’t fetch Visor: Error: no fetch today.',
  );
  expect(failing.swaps).toHaveLength(0);
});

test('a Linux package names the command for its system, and never updates itself', () => {
  const program = '/opt/visor-desktop/bin/bun';
  const release = 'https://github.com/ChadLefort/visor/releases/download/v0.2.0';

  const commandWith = (found: string) =>
    fromLinuxPackage(program, (path) => path === found)?.command?.('0.2.0');

  expect(commandWith('/var/lib/dpkg/info/visor-desktop.list')).toBe(
    `curl -LO ${release}/visor-desktop_0.2.0_amd64.deb && sudo apt install ./visor-desktop_0.2.0_amd64.deb`,
  );
  expect(commandWith('/usr/bin/pacman')).toBe(
    `sudo pacman -U ${release}/visor-desktop-0.2.0-1-x86_64.pkg.tar.zst`,
  );
  expect(commandWith('')).toBe(`sudo dnf install ${release}/visor-desktop-0.2.0-1.x86_64.rpm`);
  expect(fromLinuxPackage(program)?.updateItself).toBeUndefined();
  expect(fromLinuxPackage(APP)).toBeUndefined();
});

test('a checkout and an app from a DMG have no way to update themselves', () => {
  expect(installedAs('0.1.0', { program: '/usr/local/bin/bun' })).toEqual({});
});
