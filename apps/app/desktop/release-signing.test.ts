import { afterEach, expect, test } from 'bun:test';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { capture } from '../src/server/processes/capture';
import { compileLauncher } from './compile-launcher';
import { writeInfoPlist } from './info-plist';
import { signMacRelease } from './release-signing';
import { describeRuntime, recordedRuntime, verifyRuntimeBytes } from './runtime-integrity';

const directories: string[] = [];
const entitlements = join(import.meta.dir, 'entitlements.plist');
const unsigned = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1]);
const signed = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 2, 3, 4]);

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-release-signing-'));
  const app = join(root, 'Visor.app');
  const bun = join(app, 'Contents/MacOS/bun');
  const build = join(app, 'Contents/Resources/build.json');

  directories.push(root);
  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await mkdir(join(app, 'Contents/Resources'), { recursive: true });
  await Bun.write(bun, unsigned);

  const metadata = {
    mainProcess: 'bun',
    version: '0.2.0',
    hash: 'fixture-build-hash',
    runtimeVersions: { bun: 'fixture-version' },
    extra: { values: [1, 'preserved', null] },
    visorRuntime: {
      ...describeRuntime(unsigned),
      version: 'fixture-version',
      revision: 'fixture-revision',
    },
  };

  await Bun.write(build, JSON.stringify(metadata));

  return { root, app, bun, build, metadata };
};

test.each([undefined, 'Developer ID Application: Fixture (TEST)'])(
  'records final Bun bytes after nested signing and before sealing the app (%s)',
  async (identity) => {
    const { app, bun, build, metadata } = await fixture();
    const helper = join(app, 'Contents/Helpers/Helper.app');
    const executable = join(helper, 'Contents/MacOS/helper');
    const calls: string[] = [];

    await mkdir(join(helper, 'Contents/MacOS'), { recursive: true });
    await Bun.write(executable, unsigned);
    await signMacRelease(app, {
      identity,
      entitlements,
      run: async (command) => {
        const path = command.at(-1) ?? '';

        if (command.includes('--verify')) {
          expect(calls.at(-1)).toBe(app);
          calls.push('verify');

          return;
        }

        expect(command).toEqual(
          identity
            ? [
                '/usr/bin/codesign',
                '--force',
                '--timestamp',
                '--options',
                'runtime',
                '--preserve-metadata=identifier',
                '--entitlements',
                entitlements,
                '--sign',
                identity,
                path,
              ]
            : [
                '/usr/bin/codesign',
                '--force',
                '--preserve-metadata=identifier',
                '--sign',
                '-',
                path,
              ],
        );

        if (path === app) {
          expect(calls).toContain(bun);
          expect(calls.indexOf(executable)).toBeLessThan(calls.indexOf(helper));
          expect(await Bun.file(build).json()).toEqual({
            ...metadata,
            visorRuntime: {
              ...metadata.visorRuntime,
              sha256: describeRuntime(signed).sha256,
              binaryBytes: signed.length,
            },
          });
          verifyRuntimeBytes(await Bun.file(bun).bytes(), await recordedRuntime(dirname(build)));
        } else {
          expect(await Bun.file(build).json()).toEqual(metadata);

          if (path === bun) await Bun.write(bun, signed);
        }

        calls.push(path);
      },
    });
    expect(calls).toHaveLength(5);
    expect(calls[0]).toBe(executable);
    expect(calls.slice(-2)).toEqual([app, 'verify']);

    const runtime = await recordedRuntime(dirname(build));

    expect(() => verifyRuntimeBytes(unsigned, runtime)).toThrow('built with');
    expect(() => verifyRuntimeBytes(Buffer.from([...signed.subarray(0, -1), 9]), runtime)).toThrow(
      'built with',
    );
  },
);

test.each(['invalid JSON', '{}', '{"visorRuntime":{"sha256":"invalid"}}'])(
  'rejects invalid runtime metadata before signing: %s',
  async (json) => {
    const { app, build } = await fixture();
    const calls: string[][] = [];

    await Bun.write(build, json);
    await expect(
      signMacRelease(app, {
        entitlements,
        run: async (command) => {
          calls.push(command);
        },
      }),
    ).rejects.toThrow("doesn't record");
    expect(calls).toEqual([]);
    expect(await Bun.file(build).text()).toBe(json);
  },
);

test('rejects a mismatched staged Bun instead of blessing its bytes', async () => {
  const { app, bun, build, metadata } = await fixture();
  const calls: string[][] = [];

  await Bun.write(bun, signed);
  await expect(
    signMacRelease(app, {
      entitlements,
      run: async (command) => {
        calls.push(command);
      },
    }),
  ).rejects.toThrow('built with');
  expect(calls).toEqual([]);
  expect(await Bun.file(build).json()).toEqual(metadata);
});

test('a nested signing failure leaves metadata unchanged and never seals the app', async () => {
  const { app, bun, build, metadata } = await fixture();
  const calls: string[] = [];

  await expect(
    signMacRelease(app, {
      entitlements,
      run: async (command) => {
        calls.push(command.at(-1) ?? '');
        await Bun.write(bun, signed);
        throw new Error('fixture signing failure');
      },
    }),
  ).rejects.toThrow('fixture signing failure');
  expect(calls).toEqual([bun]);
  expect(await Bun.file(build).json()).toEqual(metadata);
});

const run = async (command: string[]) => {
  const result = await capture(command);

  if (result.code !== 0) throw new Error(result.stderr);
};

test.skipIf(process.platform !== 'darwin')(
  'real ad-hoc codesign records the signed Bun and seals build.json against later changes',
  async () => {
    const { root, app, bun, build, metadata } = await fixture();
    const source = join(root, 'fixture.c');

    await Bun.write(source, 'int main(void) { return 0; }\n');
    await compileLauncher(source, join(app, 'Contents/MacOS/launcher'));
    await writeInfoPlist(join(app, 'Contents/Info.plist'), {
      CFBundleIdentifier: 'dev.visor.release-signing-fixture',
      CFBundleExecutable: 'launcher',
      CFBundlePackageType: 'APPL',
      CFBundleVersion: '1.0',
    });
    await copyFile(process.execPath, bun);
    await run([
      '/usr/bin/codesign',
      '--force',
      '--sign',
      '-',
      '--options',
      'runtime',
      '--identifier',
      'dev.visor.bun-fixture',
      bun,
    ]);

    const before = await Bun.file(bun).bytes();

    const staged = {
      ...metadata,
      runtimeVersions: { bun: Bun.version },
      visorRuntime: { ...metadata.visorRuntime, ...describeRuntime(before) },
    };

    await Bun.write(build, JSON.stringify(staged));
    await signMacRelease(app, { entitlements, run });

    const after = await Bun.file(bun).bytes();
    const finalRuntime = await recordedRuntime(dirname(build));

    expect(after).not.toEqual(before);
    expect(() => verifyRuntimeBytes(after, finalRuntime)).not.toThrow();
    expect(() => verifyRuntimeBytes(before, finalRuntime)).toThrow('built with');
    expect(await Bun.file(build).json()).toEqual({
      ...staged,
      visorRuntime: { ...staged.visorRuntime, ...describeRuntime(after) },
    });
    await run(['/usr/bin/codesign', '--verify', '--deep', '--strict', app]);
    await Bun.write(build, JSON.stringify(staged));

    const tampered = await capture(['/usr/bin/codesign', '--verify', '--deep', '--strict', app]);

    expect(tampered.code).not.toBe(0);
  },
  60_000,
);
