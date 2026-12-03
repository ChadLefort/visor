import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { bundleLayout } from '@visor/shared/build/desktop-runtime';

import { recordedRuntime, recordRuntime, sha256, verifyRuntimeBytes } from './runtime-integrity';

const MACH_O = new Set([
  0xfe_ed_fa_ce, 0xfe_ed_fa_cf, 0xce_fa_ed_fe, 0xcf_fa_ed_fe, 0xca_fe_ba_be, 0xbe_ba_fe_ca,
]);

const isMachO = async (path: string) => {
  const file = await open(path, 'r');

  try {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(4), 0, 4, 0);

    return bytesRead === 4 && MACH_O.has(buffer.readUInt32BE(0));
  } finally {
    await file.close();
  }
};

const BUNDLE = /\.(?:app|framework|xpc|appex)$/;

const signables = async (root: string) => {
  const found: { path: string; depth: number }[] = [];

  const walk = async (directory: string, depth: number) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);

      // Symlinks point inside a bundle that gets signed anyway.
      if (entry.isSymbolicLink()) continue;

      if (entry.isDirectory()) {
        await walk(path, depth + 1);

        if (BUNDLE.test(entry.name)) found.push({ path, depth });
      } else if (entry.isFile() && (await isMachO(path))) found.push({ path, depth });
    }
  };

  await walk(root, 0);

  return found.toSorted((a, b) => b.depth - a.depth).map(({ path }) => path);
};

type SigningOptions = {
  identity?: string;
  entitlements: string;
  run: (command: string[]) => Promise<void>;
};

export const signMacRelease = async (app: string, options: SigningOptions) => {
  const { identity, entitlements, run } = options;
  const layout = bundleLayout('macos-arm64');
  const bun = Bun.file(join(app, layout.bun));
  const resources = join(app, layout.resources);
  const runtime = await recordedRuntime(resources);

  verifyRuntimeBytes(await bun.bytes(), runtime);

  const sign = (path: string) =>
    run(
      identity
        ? [
            '/usr/bin/codesign',
            '--force',
            '--timestamp',
            '--options',
            'runtime',
            // macOS grants notifications to the notifier by its identifier, set when it was built.
            '--preserve-metadata=identifier',
            '--entitlements',
            entitlements,
            '--sign',
            identity,
            path,
          ]
        : ['/usr/bin/codesign', '--force', '--preserve-metadata=identifier', '--sign', '-', path],
    );

  for (const path of await signables(app)) {
    await sign(path);
  }

  // Signing changes Bun's bytes; record them before the outer signature seals build.json.
  const bytes = await bun.bytes();

  await recordRuntime(resources, {
    ...runtime,
    sha256: sha256(bytes),
    binaryBytes: bytes.length,
  });
  await sign(app);
  await run(['/usr/bin/codesign', '--verify', '--deep', '--strict', app]);
  verifyRuntimeBytes(await bun.bytes(), await recordedRuntime(resources));
};
