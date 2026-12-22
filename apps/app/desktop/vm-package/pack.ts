import { lstatSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { $ } from 'bun';
import * as z from 'zod/mini';

import { sharedProfilePaths } from '~/server/database/profile-paths';
import { vmPackageName, vmPackagePath, vmPackageRecordPath } from '~/server/vm-visors/paths';

import { readBuildCommit } from '../build-version';
import { linkDependencies } from '../package-assets';
import { RELEASE } from '../stage-layout';
import { stageInputs } from '../stage-manifest';
import { ships } from './shipped';

const REPO = resolve(import.meta.dir, '../../../..');
const APP = join(REPO, 'apps/app');
const NOTICES = 'licenses/THIRD-PARTY-NOTICES.md';
const CPUS = ['arm64', 'x64'] as const;
const RUNTIMES = { arm64: '@oven/bun-linux-aarch64', x64: '@oven/bun-linux-x64' };

type Cpu = (typeof CPUS)[number];

const CLI = `#!/bin/sh
here=$(/usr/bin/realpath "$0") || exit 1
root=\${here%/apps/cli/dist/visor}
exec "$root/bun" --no-install "$root/apps/cli/bin/visor.ts" "$@"
`;

const nulls = (text: string) => text.split('\0').filter(Boolean);
const joined = (paths: string[]) => new Blob([paths.map((path) => `${path}\0`).join('')]);

const copySource = async (visor: string) => {
  const inputs = [...(await stageInputs(REPO)), 'apps/app/serve.ts', 'patches'];

  const listed = nulls(
    await $`git ls-files -z --cached --others --exclude-standard --deduplicate -- ${inputs}`
      .cwd(REPO)
      .text(),
  );

  // oxlint-disable-next-line visor/comments -- git ls-files still lists a file that was deleted and not committed
  const files = listed.filter((path) => lstatSync(join(REPO, path), { throwIfNoEntry: false }));

  await $`tar --null --no-xattrs -T - -cf - < ${joined(files)} | tar -xf - -C ${visor}`.cwd(REPO);
};

const buildApp = async (visor: string) => {
  await linkDependencies(REPO, visor);
  await $`${process.execPath} --bun vite build --configLoader native`
    .cwd(join(visor, 'apps/app'))
    .env({ ...process.env, NODE_ENV: 'production' })
    .quiet();
  await rm(join(visor, 'node_modules'), { recursive: true });
};

const install = async (visor: string, cpu: Cpu) => {
  const target = ['--os=linux', `--cpu=${cpu}`, '--libc=glibc', '--ignore-scripts'];
  const bun = RUNTIMES[cpu];
  const runtime = `${visor}-bun`;

  await $`${process.execPath} install --frozen-lockfile --production ${target} --filter @visor/app --filter @visor/cli`
    .cwd(visor)
    .quiet();

  await mkdir(runtime);
  await Bun.write(join(runtime, 'package.json'), '{}');
  await $`${process.execPath} add ${`${bun}@${Bun.version}`} ${target}`.cwd(runtime).quiet();
  await cp(join(runtime, 'node_modules', bun, 'bin/bun'), join(visor, 'bun'));
};

const sha256Of = async (path: string) => {
  const hasher = new Bun.CryptoHasher('sha256');

  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);

  return hasher.digest('hex');
};

const compress = async (visor: string, packed: string, level: '-1' | '-9') => {
  const found = nulls(
    await $`find . ${{ raw: '\\( -type f -o -type l \\)' }} -print0`.cwd(visor).text(),
  );

  const files = found.map((path) => path.slice(2)).filter(ships);

  await $`tar --null --no-xattrs -T - -cf - < ${joined(files)} | gzip ${level} > ${packed}`
    .cwd(visor)
    .env({ ...process.env, COPYFILE_DISABLE: '1' });
};

const packFor = async (cpu: Cpu, built: string, into: string, level: '-1' | '-9') => {
  const visor = join(dirname(built), cpu);
  const packed = `${visor}.tar.gz`;
  const cli = join(visor, 'apps/cli/dist/visor');

  await cp(built, visor, { recursive: true, verbatimSymlinks: true });
  await install(visor, cpu);
  await Bun.write(cli, CLI);
  await chmod(cli, 0o755);
  await cp(join(import.meta.dir, NOTICES), join(visor, NOTICES));
  await compress(visor, packed, level);

  const sha256 = await sha256Of(packed);

  await mkdir(dirname(into), { recursive: true, mode: 0o700 });
  await rename(packed, into).catch(() => cp(packed, into));
  console.log(`Packed ${into}, ${Math.round(Bun.file(into).size / 1e6)} MB.`);

  return sha256;
};

const packRelease = async (built: string) => {
  const { version } = z
    .object({ version: z.string() })
    .parse(await Bun.file(join(APP, 'package.json')).json());

  const commit = await readBuildCommit(REPO);

  for (const cpu of CPUS) {
    const into = join(APP, RELEASE, vmPackageName(version, cpu));
    const sha256 = await packFor(cpu, built, into, '-9');

    // oxlint-disable-next-line visor/comments -- sha256sum and shasum skip lines that start with #
    await Bun.write(`${into}.sha256`, `# ${commit}\n${sha256}  ${basename(into)}\n`);
  }
};

const packProfile = async (built: string, profile: string, build: string | undefined) => {
  const cpu = CPUS.find((name) => name === process.arch);

  if (!cpu) throw new Error(`Visor has no copy for VMs on ${process.arch}.`);

  const sha256 = await packFor(cpu, built, vmPackagePath(profile), '-1');

  await Bun.write(
    vmPackageRecordPath(profile),
    JSON.stringify({ build: build ?? (await readBuildCommit(REPO)), sha256 }),
  );
};

const [first = sharedProfilePaths().root, build] = process.argv.slice(2);
const work = await mkdtemp(join(tmpdir(), 'visor-vm-package-'));
const built = join(work, 'built');

try {
  await mkdir(built);
  await copySource(built);
  await buildApp(built);

  if (first === '--release') await packRelease(built);
  else await packProfile(built, first, build);
} finally {
  await rm(work, { recursive: true, force: true });
}
