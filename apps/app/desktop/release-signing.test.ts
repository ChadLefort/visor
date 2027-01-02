import { expect, test } from 'bun:test';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { capture } from '../src/lib/processes/capture';
import { writeInfoPlist } from './info-plist';
import { APP_INFO, macTest, nativeBinaries } from './mac-app.fixture';
import { signMacFolder, signMacRelease } from './release-signing';
import { describeRuntime, recordedRuntime, verifyRuntimeBytes } from './runtime-integrity';

const native = nativeBinaries();
const temporary = temporaryDirectories('visor-release-signing-');
const entitlements = join(import.meta.dir, 'entitlements.plist');
const host = { entitlements: join(import.meta.dir, 'host.entitlements') };
const unsigned = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1]);
const signed = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 2, 3, 4]);

const fixture = async () => {
  const root = await temporary();
  const app = join(root, 'Visor.app');
  const bun = join(app, 'Contents/MacOS/bun');
  const build = join(app, 'Contents/Resources/build.json');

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

test('a build that is never notarized asks for no timestamp', async () => {
  const { app } = await fixture();
  const stamps = new Set<string | undefined>();

  await signMacRelease(app, {
    identity: 'FIXTURE',
    entitlements,
    host,
    timestamp: false,
    run: async (command) => {
      if (!command.includes('--verify')) {
        stamps.add(command.find((part) => part.startsWith('--timestamp')));
      }
    },
  });

  // oxlint-disable-next-line visor/comments -- codesign asks Apple for one on its own when a Developer ID signs without the option.
  expect([...stamps]).toEqual(['--timestamp=none']);
});

test.each([
  [undefined, ['--sign', '-']],
  [
    'Developer ID Application: Fixture (TEST)',
    ['--sign', 'Developer ID Application: Fixture (TEST)'],
  ],
  [
    { hash: 'FIXTURE', keychain: '/local.keychain' },
    ['--sign', 'FIXTURE', '--keychain', '/local.keychain'],
  ],
])(
  'records final Bun bytes after nested signing and before sealing the app (%p)',
  async (identity, signer) => {
    const { app, bun, build, metadata } = await fixture();
    const helper = join(app, 'Contents/Helpers/Helper.app');
    const executable = join(helper, 'Contents/MacOS/helper');
    const calls: string[] = [];

    await mkdir(join(helper, 'Contents/MacOS'), { recursive: true });
    await Bun.write(executable, unsigned);
    await signMacRelease(app, {
      identity,
      entitlements,
      host,
      run: async (command) => {
        const path = command.at(-1) ?? '';

        if (command.includes('--verify')) {
          expect(calls.at(-1)).toBe(app);
          calls.push('verify');

          return;
        }

        expect(command.slice(-signer.length - 1)).toEqual([...signer, path]);
        expect(command.includes('--timestamp')).toBe(Boolean(identity));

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

test.each([undefined, 'Developer ID Application: Fixture (TEST)'])(
  "signs the payload with the backend's entitlements and keeps the app's own code's (%s)",
  async (identity) => {
    const { app } = await fixture();
    const background = join(app, 'Contents/MacOS/Visor');
    const addon = join(app, 'Contents/Resources/app/node_modules/addon/addon.node');
    const executable = join(app, 'Contents/MacOS/VisorMac');
    const extension = join(app, 'Contents/PlugIns/Share.appex');
    const dockTile = join(app, 'Contents/PlugIns/VisorDockTile.docktileplugin');
    const signed = new Map<string, string[]>();

    for (const path of [
      background,
      addon,
      executable,
      join(extension, 'Contents/MacOS/Share'),
      join(dockTile, 'Contents/MacOS/VisorDockTile'),
    ]) {
      await mkdir(dirname(path), { recursive: true });
      await Bun.write(path, unsigned);
    }

    await signMacRelease(app, {
      identity,
      entitlements,
      host,
      run: async (command) => {
        if (!command.includes('--verify')) signed.set(command.at(-1) ?? '', command);
      },
    });

    const metadata = (path: string) =>
      signed
        .get(path)
        ?.filter(
          (part) =>
            part.startsWith('--preserve') ||
            part.endsWith('.entitlements') ||
            part.endsWith('.plist'),
        );

    const backend = identity
      ? ['--preserve-metadata=identifier', entitlements]
      : ['--preserve-metadata=identifier'];

    for (const path of [background, addon, join(app, 'Contents/MacOS/bun')]) {
      expect(metadata(path)).toEqual(backend);
    }

    for (const path of [executable, extension, dockTile]) {
      expect(metadata(path)).toEqual(['--preserve-metadata=identifier,entitlements,flags']);
    }

    expect(metadata(app)).toEqual(
      identity
        ? ['--preserve-metadata=identifier', host.entitlements]
        : ['--preserve-metadata=identifier'],
    );
    expect([...signed.keys()].at(-1)).toBe(app);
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
        host,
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
      host,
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
      host,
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

macTest(
  'real ad-hoc codesign records the signed Bun and seals build.json against later changes',
  async () => {
    const { app, bun, build, metadata } = await fixture();

    await copyFile(native.executable, join(app, 'Contents/MacOS/launcher'));
    await writeInfoPlist(join(app, 'Contents/Info.plist'), APP_INFO);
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
    await signMacRelease(app, { entitlements, host: { entitlements }, run });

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

macTest(
  "real codesign of a native host keeps its own code's entitlements and seals the payload's",
  async () => {
    const { root, app, bun, build, metadata } = await fixture();
    const tool = join(app, 'Contents/Helpers/tool');
    const own = join(root, 'own.entitlements');
    const key = 'com.apple.security.cs.disable-executable-page-protection';

    await mkdir(dirname(tool), { recursive: true });
    await copyFile(native.executable, join(app, 'Contents/MacOS/launcher'));
    await copyFile(native.executable, tool);
    await writeInfoPlist(join(app, 'Contents/Info.plist'), APP_INFO);
    await copyFile(process.execPath, bun);
    await Bun.write(
      own,
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>${key}</key><true/></dict></plist>`,
    );
    await run(['/usr/bin/codesign', '--force', '--sign', '-', '--entitlements', own, tool]);
    await Bun.write(
      build,
      JSON.stringify({
        ...metadata,
        visorRuntime: { ...metadata.visorRuntime, ...describeRuntime(await Bun.file(bun).bytes()) },
      }),
    );
    await signMacRelease(app, { entitlements, host: { entitlements: own }, run });

    const shown = await capture(['/usr/bin/codesign', '-d', '--entitlements', '-', tool]);

    expect(shown.stdout + shown.stderr).toContain(key);
    await run(['/usr/bin/codesign', '--verify', '--deep', '--strict', app]);
  },
  60_000,
);

test("signs a folder's programs and libraries, each checked, and leaves scripts alone", async () => {
  const root = await temporary();
  const signed: string[] = [];
  const verified: string[] = [];

  await Bun.write(join(root, 'bun'), unsigned);
  await Bun.write(join(root, 'node_modules/addon/addon.node'), unsigned);
  await Bun.write(join(root, 'visor'), '#!/bin/sh');
  await signMacFolder(root, {
    identity: 'Developer ID Application: Fixture (TEST)',
    entitlements,
    run: async (command) => {
      const path = command.at(-1) ?? '';

      if (command.includes('--verify')) {
        verified.push(path);

        return;
      }

      expect(command).toContain(entitlements);
      expect(command).toContain('runtime');
      signed.push(path);
    },
  });

  const expected = [join(root, 'node_modules/addon/addon.node'), join(root, 'bun')];

  expect(signed).toEqual(expected);
  expect(verified).toEqual(expected);
});
