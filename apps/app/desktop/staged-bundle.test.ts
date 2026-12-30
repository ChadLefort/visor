import { expect, test } from 'bun:test';
import { chmod, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { bundleLayout, LINUX_BUILD } from '@visor/shared/build/desktop-runtime';
import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { inspectResources } from './resources';
import { describeRuntime } from './runtime-integrity';
import { writeStageManifest } from './stage-manifest';
import { stagedBundle } from './staged-bundle';

const temporary = temporaryDirectories('visor-staged-bundle-');
const layout = bundleLayout('linux-x64');
const launcher = `${layout.binaries}/launcher`;
const main = `${layout.resources}/main.js`;
const bun = Buffer.from('fixture runtime');

const fixture = async () => {
  const artifact = await realpath(await temporary());
  const app = join(artifact, LINUX_BUILD.bundle);

  const files = {
    [launcher]: 'launcher',
    [layout.bun]: bun,
    [main]: 'window',
    [layout.backend]: 'backend',
    [`${layout.resources}/build.json`]: JSON.stringify({ visorRuntime: describeRuntime(bun) }),
  };

  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(app, path)), { recursive: true });
    await writeFile(join(app, path), contents, { mode: 0o755 });
  }

  const record = async () => writeStageManifest(artifact, { files: await inspectResources(app) });

  await record();

  return { artifact, app, record };
};

test('a staged app that matches its manifest and its recorded Bun is taken', async () => {
  const { artifact, app } = await fixture();

  expect(await stagedBundle(artifact)).toEqual({ app, artifact });
});

test.each([launcher, layout.bun, main, layout.backend])(
  'an app without %s is refused',
  async (path) => {
    const { artifact, app, record } = await fixture();

    await rm(join(app, path));
    await record();
    await expect(stagedBundle(artifact)).rejects.toThrow(`Incomplete Visor bundle: ${path}`);
  },
);

test.each([launcher, layout.bun])('an app whose %s cannot run is refused', async (path) => {
  const { artifact, app } = await fixture();

  await chmod(join(app, path), 0o644);
  await expect(stagedBundle(artifact)).rejects.toThrow('Non-executable');
});

test('an app that changed after staging, or links elsewhere, is refused', async () => {
  const { artifact, app } = await fixture();

  await writeFile(join(app, main), 'tampered');
  await expect(stagedBundle(artifact)).rejects.toThrow('differs from its manifest');
  await symlink(join(app, main), join(app, layout.resources, 'link'));
  await expect(stagedBundle(artifact)).rejects.toThrow('symlink');
});

test('a Bun other than the one the build recorded is refused', async () => {
  const { artifact, app, record } = await fixture();

  await writeFile(join(app, layout.bun), 'another runtime');
  await record();
  await expect(stagedBundle(artifact)).rejects.toThrow('built with');
});

test('a missing, malformed or linked manifest is refused', async () => {
  const { artifact } = await fixture();
  const manifest = join(artifact, 'manifest.json');
  const elsewhere = join(artifact, 'elsewhere.json');

  await writeFile(elsewhere, await Bun.file(manifest).text());

  for (const contents of ['not json', '{}', JSON.stringify({ files: 'none' })]) {
    await writeFile(manifest, contents);
    await expect(stagedBundle(artifact)).rejects.toThrow();
  }

  await rm(manifest);
  await expect(stagedBundle(artifact)).rejects.toThrow();
  await symlink(elsewhere, manifest);
  await expect(stagedBundle(artifact)).rejects.toThrow('Invalid desktop staging manifest');
});
