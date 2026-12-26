import { lstatSync } from 'node:fs';
import { chmod, cp, link, mkdir, mkdtemp, readFile, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { TERMINAL_PACKAGE, terminalPackageName } from '@visor/shared/build/terminal-package.node';
import type { TerminalPlatform } from '@visor/shared/build/terminal-package.node';
import { $ } from 'bun';
import * as z from 'zod/mini';

import { sharedProfilePaths } from '~/server/database/profile-paths';
import { vmPackagePath, vmPackageRecordPath } from '~/server/vm-visors/paths';

import { bundleAppManifest } from '../app-manifest';
import { readBuildCommit } from '../build-version';
import { notarizeFolder, runCommand } from '../mac-release';
import { withoutNotaryCredentials } from '../notary-credentials';
import { linkDependencies } from '../package-assets';
import { signMacFolder } from '../release-signing';
import { bundleSkills, REPOSITORY_SKILLS, skillSources } from '../release-skills';
import { sha256 } from '../runtime-integrity';
import { RELEASE } from '../stage-layout';
import { stageInputs, stageRelease } from '../stage-manifest';
import { ships } from './shipped';

const REPO = resolve(import.meta.dir, '../../../..');
const APP = join(REPO, 'apps/app');
const NOTICES = 'licenses/THIRD-PARTY-NOTICES.md';
const ENTITLEMENTS = join(APP, 'desktop/entitlements.plist');
const CLI_PATH = 'apps/cli/dist/visor';

const PLATFORMS: Record<TerminalPlatform, { target: string[]; bun: string }> = {
  'macos-arm64': { target: ['--os=darwin', '--cpu=arm64'], bun: '@oven/bun-darwin-aarch64' },
  'linux-arm64': {
    target: ['--os=linux', '--cpu=arm64', '--libc=glibc'],
    bun: '@oven/bun-linux-aarch64',
  },
  'linux-x64': {
    target: ['--os=linux', '--cpu=x64', '--libc=glibc'],
    bun: '@oven/bun-linux-x64',
  },
};

const isPlatform = (name: string): name is TerminalPlatform => Object.hasOwn(PLATFORMS, name);

const CLI = `#!/bin/sh
here=$(PATH=/usr/bin:/bin realpath "$0") || exit 1
root=\${here%/${CLI_PATH}}
exec "$root/bun" --config="$root/bunfig.toml" --no-env-file --no-install "$root/apps/cli/bin/visor.ts" "$@"
`;

const nulls = (text: string) => text.split('\0').filter(Boolean);
const joined = (paths: string[]) => new Blob([paths.map((path) => `${path}\0`).join('')]);

const appVersion = async () =>
  z.object({ version: z.string() }).parse(await Bun.file(join(APP, 'package.json')).json()).version;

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

const addResources = async (resources: string) => {
  const { skills } = stageRelease();
  const tools = join(resources, DESKTOP_RUNTIME.tools);

  await bundleSkills(
    skillSources(skills, REPOSITORY_SKILLS),
    join(resources, DESKTOP_RUNTIME.skills),
  );
  await bundleAppManifest(resources);
  await mkdir(tools);
  await symlink('../../../cli/dist/visor', join(tools, TERMINAL_PACKAGE.visor));
};

const buildApp = async (visor: string) => {
  const env = { ...withoutNotaryCredentials(process.env), NODE_ENV: 'production' };
  const build = $`${process.execPath} --bun vite build --configLoader native`;
  const app = join(visor, TERMINAL_PACKAGE.app);

  await linkDependencies(REPO, visor);
  await build.cwd(app).env(env).quiet();
  await $`${process.execPath} run --cwd apps/frame build && ${process.execPath} apps/app/src/build/frame-page.ts`
    .cwd(visor)
    .env(env)
    .quiet();
  await rm(join(visor, 'node_modules'), { recursive: true });
  await addResources(join(app, 'dist'));
};

const install = async (visor: string, platform: TerminalPlatform) => {
  const { target, bun } = PLATFORMS[platform];
  const options = [...target, '--ignore-scripts'];
  const runtime = `${visor}-bun`;

  await $`${process.execPath} install --frozen-lockfile --production ${options} --filter @visor/app --filter @visor/cli`
    .cwd(visor)
    .quiet();

  await mkdir(runtime);
  await Bun.write(join(runtime, 'package.json'), '{}');
  await $`${process.execPath} add ${`${bun}@${Bun.version}`} ${options}`.cwd(runtime).quiet();
  await cp(join(runtime, 'node_modules', bun, 'bin/bun'), join(visor, TERMINAL_PACKAGE.bun));
};

const removeUnshipped = async (visor: string) => {
  const found = nulls(
    await $`find . ${{ raw: '\\( -type f -o -type l \\)' }} -print0`.cwd(visor).text(),
  );

  const left = found.map((path) => path.slice(2)).filter((path) => !ships(path));

  await Promise.all(left.map((path) => rm(join(visor, path))));
  await $`find . -type d -empty -delete`.cwd(visor);
};

const sign = async (visor: string) => {
  const identity = process.env.VISOR_SIGN_IDENTITY;

  await signMacFolder(visor, { identity, entitlements: ENTITLEMENTS, run: runCommand });

  if (identity) await notarizeFolder(visor, join(visor, TERMINAL_PACKAGE.bun));
};

const nameForLogin = async (visor: string) => {
  const background = join(visor, TERMINAL_PACKAGE.background);

  await mkdir(dirname(background));
  await link(join(visor, TERMINAL_PACKAGE.bun), background);
};

const packFor = async (
  platform: TerminalPlatform,
  built: string,
  into: string,
  level: '-1' | '-9',
) => {
  const work = join(dirname(built), platform);
  const visor = join(work, TERMINAL_PACKAGE.directory);
  const packed = join(work, 'packed.tar.gz');
  const cli = join(visor, CLI_PATH);

  await mkdir(work);
  await cp(built, visor, { recursive: true, verbatimSymlinks: true });
  await install(visor, platform);
  await Bun.write(cli, CLI);
  await chmod(cli, 0o755);
  await symlink(CLI_PATH, join(visor, TERMINAL_PACKAGE.visor));
  await cp(join(import.meta.dir, NOTICES), join(visor, NOTICES));
  await removeUnshipped(visor);

  if (platform === 'macos-arm64') {
    await sign(visor);
    // oxlint-disable-next-line visor/comments -- codesign writes a new file
    // After signing, which would leave the second name on the unsigned Bun.
    await nameForLogin(visor);
  }

  await $`tar --no-xattrs -cf - ${TERMINAL_PACKAGE.directory} | gzip ${level} > ${packed}`
    .cwd(work)
    .env({ ...process.env, COPYFILE_DISABLE: '1' });
  await mkdir(dirname(into), { recursive: true, mode: 0o700 });
  await rename(packed, into).catch(() => cp(packed, into));
  await rm(work, { recursive: true });
  console.log(`Packed ${into}, ${Math.round(Bun.file(into).size / 1e6)} MB.`);

  return sha256(await readFile(into));
};

const packRelease = async (built: string, platforms: string[], commit: string) => {
  const version = await appVersion();

  if (!platforms.length || !platforms.every(isPlatform)) {
    throw new Error(`--release takes one or more of ${Object.keys(PLATFORMS).join(', ')}.`);
  }

  for (const platform of platforms) {
    const into = join(APP, RELEASE, terminalPackageName(version, platform));
    const digest = await packFor(platform, built, into, '-9');

    // oxlint-disable-next-line visor/comments -- sha256sum and shasum skip lines that start with #
    await Bun.write(`${into}.sha256`, `# ${commit}\n${digest}  ${basename(into)}\n`);
  }
};

const packProfile = async (built: string, profile: string, build: string) => {
  const platform = `linux-${process.arch}`;

  if (!isPlatform(platform)) throw new Error(`Visor has no copy for VMs on ${process.arch}.`);

  const digest = await packFor(platform, built, vmPackagePath(profile), '-1');

  await Bun.write(vmPackageRecordPath(profile), JSON.stringify({ build, sha256: digest }));
};

const [first = sharedProfilePaths().root, ...rest] = process.argv.slice(2);
const work = await mkdtemp(join(tmpdir(), 'visor-terminal-package-'));
const built = join(work, 'built');

try {
  const commit = await readBuildCommit(REPO);

  await mkdir(built);
  await copySource(built);
  await buildApp(built);
  await Bun.write(
    join(built, TERMINAL_PACKAGE.build),
    JSON.stringify({ visorBuild: { version: await appVersion(), commit } }),
  );

  if (first === '--release') await packRelease(built, rest, commit);
  else await packProfile(built, first, rest[0] ?? commit);
} finally {
  await rm(work, { recursive: true, force: true });
}
