import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeGithub } from '@visor/shared/build/github.fixture';

import type { Install } from './install';
import { removeReplaced, replaceDownload } from './terminal-download';

const PLATFORM = process.platform === 'darwin' ? 'macos-arm64' : `linux-${process.arch}`;
const NAME = `Visor-Terminal-0.2.0-${PLATFORM}.tar.gz`;

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const visorAt = async (folder: string, version: string) => {
  await mkdir(folder, { recursive: true });
  await Bun.write(join(folder, 'visor'), `#!/bin/sh\necho "visor ${version} (abc123def)"\n`);
  await chmod(join(folder, 'visor'), 0o755);
};

const packed = async (home: string, version: string) => {
  const folder = join(home, `packed-${version}`);

  await visorAt(join(folder, 'visor'), version);

  const tar = Bun.spawn(['tar', '-czf', '-', '-C', folder, 'visor']);

  return new Response(tar.stdout).bytes();
};

const installed = async ({ holds = '0.2.0', sum }: { holds?: string; sum?: string } = {}) => {
  const home = await mkdtemp(join(tmpdir(), 'visor-download-'));
  const share = join(home, 'share');
  const root = join(share, 'visor');

  roots.push(home);
  await visorAt(root, '0.1.0');

  const archive = await packed(home, holds);
  const sha256 = sum ?? new Bun.CryptoHasher('sha256').update(archive).digest('hex');

  const { download } = fakeGithub('0.2.0', {
    [NAME]: archive,
    [`${NAME}.sha256`]: `# abc123def\n${sha256}  ${NAME}\n`,
  });

  const swaps: Install[] = [];
  const steps: string[] = [];

  return {
    root,
    swaps,
    steps,
    update: () =>
      replaceDownload(root, download)('0.2.0', {
        report: (step, percent) => steps.push([step, percent].join(' ').trim()),
        swap: (install) => swaps.push(install),
      }),
    says: () => new Response(Bun.spawn([join(root, 'visor')]).stdout).text(),
    beside: () => readdir(share),
  };
};

test('the new version is unpacked beside the old one, and takes its place once Visor stopped', async () => {
  const { root, swaps, steps, update, says, beside } = await installed();

  await update();
  expect(steps).toEqual(['downloading 100', 'unpacking']);
  expect(await says()).toContain('0.1.0');

  await swaps[0]?.();
  expect(await says()).toContain('0.2.0');

  await removeReplaced(root);
  expect(await beside()).toEqual(['visor']);
});

test('what else is in the folder stays, and a swap that stops halfway is undone', async () => {
  const { root, swaps, update, says } = await installed();

  await Bun.write(join(root, 'pi-sessions/chat'), 'hello');
  await update();
  await swaps[0]?.();
  expect(await says()).toContain('0.2.0');
  expect(await Bun.file(join(root, 'pi-sessions/chat')).text()).toBe('hello');

  const refused = await installed();

  await refused.update();
  await rm(join(refused.root, '../.visor-update/visor/visor'));
  await mkdir(join(refused.root, '../.visor-update/previous'));
  await expect(refused.swaps[0]?.()).rejects.toThrow();
  expect(await refused.says()).toContain('0.1.0');
});

test.each([
  ['another file than GitHub published', { sum: '0'.repeat(64) }, 'didn’t match its published'],
  ['another version than its name says', { holds: '0.1.9' }, 'holds another version'],
])('%s is thrown away, and Visor stays as it is', async (_name, release, reason) => {
  const { swaps, update, says, beside } = await installed(release);

  await expect(update()).rejects.toThrow(reason);
  expect(swaps).toHaveLength(0);
  expect(await says()).toContain('0.1.0');
  expect(await beside()).toEqual(['visor']);
});
