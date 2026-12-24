import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createVmPackage } from './package';
import { vmPackagePath, vmPackageRecordPath } from './paths';

const BUILD = '0.1.0 (abc123def)';
const COPY = 'a copy of Visor';
const SHA256 = new Bun.CryptoHasher('sha256').update(COPY).digest('hex');
const NAME = `Visor-Terminal-0.1.0-linux-${process.arch}.tar.gz`;
const CHECKSUM = `# abc123def\n${SHA256}  ${NAME}\n`;

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const profileDirectory = async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-package-'));

  roots.push(profile);

  return profile;
};

const github = (files: Record<string, string>) => {
  const asked: string[] = [];

  const download = (async (url: string) => {
    const name = url.split('/').slice(-2).join('/');

    asked.push(name);

    return name in files ? new Response(files[name]) : new Response('', { status: 404 });
  }) as typeof fetch;

  return { asked, download };
};

it("downloads the app's own version once, and keeps it", async () => {
  const profile = await profileDirectory();

  const { asked, download } = github({
    [`v0.1.0/${NAME}`]: COPY,
    [`v0.1.0/${NAME}.sha256`]: CHECKSUM,
  });

  const app = createVmPackage({ profile, checkout: undefined, build: BUILD, download });
  const expected = { path: vmPackagePath(profile), version: SHA256 };

  expect(await app.held()).toBeUndefined();
  expect(await Promise.all([app.get(), app.get()])).toEqual([expected, expected]);
  expect(await app.get()).toEqual(expected);
  expect(asked).toHaveLength(2);
  expect(await Bun.file(expected.path).text()).toBe(COPY);

  const updated = createVmPackage({ profile, checkout: undefined, build: '0.2.0 (def456abc)' });

  expect(await updated.held()).toBeUndefined();
});

it("keeps nothing that doesn't match its checksum, and says when there's no download", async () => {
  const profile = await profileDirectory();

  const changed = github({
    [`v0.1.0/${NAME}`]: 'something else',
    [`v0.1.0/${NAME}.sha256`]: CHECKSUM,
  });

  const get = ({ download }: Pick<typeof changed, 'download'>) =>
    createVmPackage({ profile, checkout: undefined, build: BUILD, download }).get();

  await expect(get(changed)).rejects.toThrow('didn’t match its published checksum');
  expect(await readdir(join(profile, 'vm-visors'))).toEqual([]);
  await expect(get(github({}))).rejects.toThrow('this build has none');
});

it('an app built from another commit than its release takes nothing from it', async () => {
  const profile = await profileDirectory();

  const { asked, download } = github({
    [`v0.1.0/${NAME}`]: COPY,
    [`v0.1.0/${NAME}.sha256`]: CHECKSUM,
  });

  const app = createVmPackage({
    profile,
    checkout: undefined,
    build: '0.1.0 (def456abc)',
    download,
  });

  await expect(app.found()).rejects.toThrow('this build has none');
  await expect(app.get()).rejects.toThrow('this build has none');
  expect(new Set(asked)).toEqual(new Set([`v0.1.0/${NAME}.sha256`]));
});

it('a checkout packs its own, again after it moves to another commit', async () => {
  const profile = await profileDirectory();
  const packed: string[] = [];

  const checkoutAt = (build: string) =>
    createVmPackage({
      profile,
      checkout: '/work/visor',
      build,
      pack: async (options) => {
        packed.push(options.build);
        await Bun.write(
          vmPackageRecordPath(profile),
          JSON.stringify({ build: `${options.build}-dirty`, sha256: SHA256 }),
        );
      },
    });

  await checkoutAt('abc123def').get();
  await checkoutAt('abc123def').get();
  await checkoutAt('def456abc').get();
  expect(packed).toEqual(['abc123def', 'def456abc']);
});
