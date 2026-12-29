import { cp, lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import type { BuildVersion } from '@visor/shared/build/build-version';
import { bundleLayout, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { bundleAppManifest } from './app-manifest';
import { recordBuildVersion } from './build-version';
import { compileLauncher } from './compile-launcher';
import { readInfoPlist } from './info-plist';
import { bundleSkills, REPOSITORY_SKILLS, skillSources } from './release-skills';
import { recordedRuntime, recordRuntime, verifyRuntimeBytes } from './runtime-integrity';
import type { Runtime } from './runtime-integrity';
import { STAGE_RESOURCES, stageRelease } from './stage-manifest';

const layout = bundleLayout('macos-arm64');

// oxlint-disable-next-line visor/comments -- Xcode names a native app's executable after its product
// Laid out as a Mac app's Contents, where daemonLaunch(), appBundle() and the launcher
// look. The login agent runs MacOS/Visor when it's there, so a native app's own executable needs
// another name.
export const BACKEND_PAYLOAD = {
  binaries: 'MacOS',
  resources: 'Resources',
  programs: ['launcher', DESKTOP_RUNTIME.helpers.bun, DESKTOP_RUNTIME.helpers.background],
  build: 'build.json',
  app: 'app',
} as const;

const addReleaseResources = async (resources: string) => {
  const release = stageRelease();

  await bundleSkills(
    skillSources(release.skills, REPOSITORY_SKILLS),
    join(resources, DESKTOP_RUNTIME.skills),
  );
  await bundleAppManifest(resources);
};

type Build = { bun: Uint8Array; runtime: Runtime; version: BuildVersion };

export const layOutBackendPayload = async (
  project: string,
  into: string,
  { bun, runtime, version }: Build,
) => {
  const binaries = join(into, BACKEND_PAYLOAD.binaries);
  const resources = join(into, BACKEND_PAYLOAD.resources);
  const app = join(resources, BACKEND_PAYLOAD.app);
  const { bun: bunName, background } = DESKTOP_RUNTIME.helpers;

  await mkdir(into);
  await mkdir(binaries);
  await mkdir(app, { recursive: true });
  await writeFile(join(binaries, bunName), bun, { mode: 0o755 });
  await compileLauncher(join(project, 'desktop/launcher.c'), join(binaries, 'launcher'));
  // oxlint-disable-next-line visor/comments -- macOS names a background item after its program
  // What the login agent runs, so macOS names the background item Visor, not bun.
  await compileLauncher(join(project, 'desktop/background.c'), join(binaries, background));

  for (const [from, to] of Object.entries(STAGE_RESOURCES)) {
    await cp(join(project, from), join(app, to), { recursive: true, verbatimSymlinks: true });
  }

  await recordRuntime(resources, runtime);
  await recordBuildVersion(resources, version);
  await addReleaseResources(app);
};

const PAYLOAD_PROGRAMS = new Set<string>(BACKEND_PAYLOAD.programs);

const assertExecutableFile = async (path: string, what: string) => {
  const stats = await lstat(path).catch(() => undefined);

  if (!stats?.isFile() || stats.isSymbolicLink() || (stats.mode & 0o111) === 0) {
    throw new Error(`${what} is missing or not executable: ${path}`);
  }
};

export const assertNativeAppBundle = async (app: string) => {
  if (!isAbsolute(app)) {
    throw new Error('The native app bundle must be an absolute path.');
  }

  const stats = await lstat(app).catch(() => undefined);

  if (!stats?.isDirectory() || stats.isSymbolicLink()) {
    throw new Error('The native app bundle must be an existing .app directory.');
  }

  const info = await readInfoPlist(join(app, 'Contents/Info.plist')).catch(() => undefined);
  const executable = info?.CFBundleExecutable;

  if (typeof executable !== 'string' || !executable || executable.includes('/')) {
    throw new Error('The native app bundle has no valid CFBundleExecutable.');
  }

  if (PAYLOAD_PROGRAMS.has(executable)) {
    throw new Error(
      `The native app executable cannot be named "${executable}"; the backend payload installs Contents/MacOS/${executable}.`,
    );
  }

  await assertExecutableFile(join(app, layout.binaries, executable), 'The native app executable');
};

const assertBackendPayload = async (payload: string) => {
  if (!isAbsolute(payload)) {
    throw new Error('The backend payload must be an absolute path.');
  }

  const stats = await lstat(payload).catch(() => undefined);

  if (!stats?.isDirectory() || stats.isSymbolicLink()) {
    throw new Error('The backend payload must be an existing directory.');
  }

  for (const program of BACKEND_PAYLOAD.programs) {
    await assertExecutableFile(
      join(payload, BACKEND_PAYLOAD.binaries, program),
      `Payload binary ${program}`,
    );
  }

  const resources = join(payload, BACKEND_PAYLOAD.resources);
  const appStats = await lstat(join(resources, BACKEND_PAYLOAD.app)).catch(() => undefined);

  if (!appStats?.isDirectory() || appStats.isSymbolicLink()) {
    throw new Error('The backend payload is missing Resources/app.');
  }

  if (
    !(await Bun.file(join(resources, BACKEND_PAYLOAD.app, DESKTOP_RUNTIME.daemonProgram)).exists())
  ) {
    throw new Error('The backend payload is missing the backend.');
  }

  const bun = join(payload, BACKEND_PAYLOAD.binaries, DESKTOP_RUNTIME.helpers.bun);

  verifyRuntimeBytes(await Bun.file(bun).bytes(), await recordedRuntime(resources));
};

export const installBackendPayload = async (payload: string, app: string) => {
  await assertNativeAppBundle(app);
  await assertBackendPayload(payload);

  const binaries = join(app, layout.binaries);
  const resources = join(app, layout.resources);

  await Promise.all([mkdir(binaries, { recursive: true }), mkdir(resources, { recursive: true })]);

  for (const program of BACKEND_PAYLOAD.programs) {
    const target = join(binaries, program);

    await rm(target, { force: true });
    await cp(join(payload, BACKEND_PAYLOAD.binaries, program), target);
  }

  const buildTarget = join(resources, BACKEND_PAYLOAD.build);
  const appTarget = join(resources, BACKEND_PAYLOAD.app);

  await rm(buildTarget, { force: true });
  await cp(join(payload, BACKEND_PAYLOAD.resources, BACKEND_PAYLOAD.build), buildTarget);
  await rm(appTarget, { recursive: true, force: true });
  await cp(join(payload, BACKEND_PAYLOAD.resources, BACKEND_PAYLOAD.app), appTarget, {
    recursive: true,
    verbatimSymlinks: true,
  });

  const bun = join(binaries, DESKTOP_RUNTIME.helpers.bun);

  verifyRuntimeBytes(await Bun.file(bun).bytes(), await recordedRuntime(resources));
};
