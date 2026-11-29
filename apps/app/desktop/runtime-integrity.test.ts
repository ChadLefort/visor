import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  describeRuntime,
  readBuild,
  recordedRuntime,
  recordRuntime,
  verifyBundledRuntime,
  verifyRuntimeBytes,
} from './runtime-integrity';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const bytes = await readFile(process.execPath);

test('records the Bun running the build and accepts only its exact bytes', () => {
  const runtime = describeRuntime(bytes);

  expect(() => verifyRuntimeBytes(bytes, runtime)).not.toThrow();
  expect(() => verifyRuntimeBytes(bytes.subarray(1), runtime)).toThrow('built with');

  const flipped = new Uint8Array(bytes);

  flipped[flipped.length - 1] = (flipped.at(-1) ?? 0) ^ 1;
  expect(() => verifyRuntimeBytes(flipped, runtime)).toThrow('built with');
});

const temporary = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-runtime-')));

  directories.push(root);

  return root;
};

test('reads the record from build.json and refuses one without it', async () => {
  const root = await temporary();
  const runtime = describeRuntime(bytes);
  const build = join(root, 'build.json');

  await writeFile(build, JSON.stringify({ mainProcess: 'bun', visorRuntime: runtime }));
  expect(await recordedRuntime(root)).toEqual(runtime);

  for (const json of [
    '{"mainProcess":"bun"}',
    JSON.stringify({ visorRuntime: { ...runtime, sha256: 'not-a-digest' } }),
    '{ "visorRuntime": [',
  ]) {
    await writeFile(build, json);
    await expect(recordedRuntime(root)).rejects.toThrow("doesn't record");
  }

  await rm(build);
  await expect(recordedRuntime(root)).rejects.toThrow("doesn't record");
});

test("records the runtime in a new build.json or beside Electrobun's metadata", async () => {
  const root = await temporary();
  const runtime = describeRuntime(bytes);
  const build = join(root, 'build.json');

  await recordRuntime(root, runtime);
  expect(await Bun.file(build).json()).toEqual({
    runtimeVersions: { bun: runtime.version },
    visorRuntime: runtime,
  });

  await writeFile(
    build,
    JSON.stringify({ mainProcess: 'bun', runtimeVersions: { bun: 'other' }, hash: 'kept' }),
  );
  await recordRuntime(root, runtime);
  expect(await readBuild(root)).toEqual({
    mainProcess: 'bun',
    hash: 'kept',
    runtimeVersions: { bun: runtime.version },
    visorRuntime: runtime,
  });
});

test('the app checks its own Bun against the build.json beside its resources', async () => {
  const root = await temporary();
  const resources = join(root, 'Visor.app/Contents/Resources/app');
  const build = join(root, 'Visor.app/Contents/Resources/build.json');

  await mkdir(resources, { recursive: true });
  await writeFile(build, JSON.stringify({ visorRuntime: describeRuntime(bytes) }));
  await verifyBundledRuntime(resources);

  await writeFile(build, JSON.stringify({ visorRuntime: describeRuntime(bytes.subarray(1)) }));
  await expect(verifyBundledRuntime(resources)).rejects.toThrow('built with');
});
