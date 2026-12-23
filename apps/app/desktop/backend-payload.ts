import { cp, lstat, mkdir, readdir, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { bundleLayout, DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { bundleAppManifest } from './app-manifest';
import { readInfoPlist } from './info-plist';
import { bundleSkills, REPOSITORY_SKILLS, skillSources } from './release-skills';
import { recordedRuntime, verifyRuntimeBytes } from './runtime-integrity';
import { stageRelease } from './stage-manifest';

const layout = bundleLayout('macos-arm64');

// oxlint-disable-next-line visor/comments -- Xcode names a native app's executable after its product
// Laid out as the Electrobun app's Contents, where daemonLaunch(), appBundle() and the launcher
// look. The login agent runs MacOS/Visor when it's there, so a native app's own executable needs
// another name.
export const BACKEND_PAYLOAD = {
  binaries: 'MacOS',
  resources: 'Resources',
  programs: ['launcher', DESKTOP_RUNTIME.helpers.bun, DESKTOP_RUNTIME.helpers.background],
  build: 'build.json',
  app: 'app',
} as const;

const ELECTROBUN_WINDOW_CODE = 'bun';

export const assertEmptyDirectory = async (path: string) => {
  if (!isAbsolute(path) || (await readdir(path)).length) {
    throw new Error('The backend payload goes into an empty directory, by absolute path.');
  }
};

const copyPrograms = async (app: string, into: string) => {
  const binaries = join(into, BACKEND_PAYLOAD.binaries);

  await mkdir(binaries);

  for (const program of BACKEND_PAYLOAD.programs) {
    await cp(join(app, layout.binaries, program), join(binaries, program));
  }
};

const copyResources = async (app: string, into: string) => {
  const from = join(app, layout.resources);
  const resources = join(into, BACKEND_PAYLOAD.resources);
  const windowCode = join(from, BACKEND_PAYLOAD.app, ELECTROBUN_WINDOW_CODE);

  await mkdir(resources);
  await cp(join(from, BACKEND_PAYLOAD.build), join(resources, BACKEND_PAYLOAD.build));
  await cp(join(from, BACKEND_PAYLOAD.app), join(resources, BACKEND_PAYLOAD.app), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (path) => path !== windowCode && !path.startsWith(`${windowCode}/`),
  });
};

const addReleaseResources = async (resources: string) => {
  const release = stageRelease();

  await bundleSkills(
    skillSources(release.skills, REPOSITORY_SKILLS),
    join(resources, DESKTOP_RUNTIME.skills),
  );
  await bundleAppManifest(resources, release.manifest);
};

export const extractBackendPayload = async (app: string, into: string) => {
  await assertEmptyDirectory(into);
  await copyPrograms(app, into);
  await copyResources(app, into);

  const resources = join(into, BACKEND_PAYLOAD.resources);
  const bun = join(into, BACKEND_PAYLOAD.binaries, DESKTOP_RUNTIME.helpers.bun);

  verifyRuntimeBytes(await Bun.file(bun).bytes(), await recordedRuntime(resources));
  await addReleaseResources(join(resources, BACKEND_PAYLOAD.app));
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
