import { chmod, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { CEF_FRAMEWORK } from './framework-signing';
import { MAC_HELPER_BUNDLES } from './helper-bundles';
import { describeRuntime } from './runtime-integrity';

type Files = Record<string, string | Uint8Array>;

export const ELECTROBUN_ONLY: Files = {
  [`Contents/Frameworks/${CEF_FRAMEWORK}/Chromium Embedded Framework`]: 'cef',
  ...Object.fromEntries(
    MAC_HELPER_BUNDLES.map((name) => [
      `Contents/Frameworks/${name}/Contents/MacOS/helper`,
      'helper',
    ]),
  ),
  'Contents/Info.plist': '<plist/>',
  'Contents/MacOS/notifier': 'notifier',
  'Contents/MacOS/bspatch': 'bspatch',
  'Contents/MacOS/zig-zstd': 'zstd',
  'Contents/MacOS/libasar.dylib': 'asar',
  'Contents/MacOS/libElectrobunCore.dylib': 'core',
  'Contents/MacOS/libNativeWrapper.dylib': 'wrapper',
  'Contents/Resources/AppIcon.icns': 'icon',
  'Contents/Resources/main.js': 'window',
  'Contents/Resources/preload-full.js': 'preload',
  'Contents/Resources/preload-sandboxed.js': 'preload',
  'Contents/Resources/uninstall': 'uninstall',
  'Contents/Resources/version.json': '{}',
  'Contents/Resources/app/bun/index.js': 'window code',
};

export const BACKEND_FILES: Files = {
  'Contents/MacOS/launcher': 'launcher',
  'Contents/MacOS/Visor': 'login item',
  'Contents/Resources/app/server/visor-backend.aot': 'backend',
  'Contents/Resources/app/server/backend-cli.js': 'cli',
  'Contents/Resources/app/client/index.html': 'client',
  'Contents/Resources/app/frame/index.html': 'frame',
  'Contents/Resources/app/bin/agent-desktop': 'agent-desktop',
  'Contents/Resources/app/visor-cli/visor': 'visor',
  'Contents/Resources/app/licenses/THIRD-PARTY-NOTICES.md': 'notices',
  'Contents/Resources/app/node_modules/zod/package.json': '{}',
  'Contents/Resources/app/package.json': '{"private":true,"type":"module"}',
};

const PAYLOAD_VERSION = { version: '0.2.0', commit: 'abc123def' };

export const stagedMacApp = async (root: string, files: Files = {}) => {
  const app = join(root, 'Visor.app');
  const bun = files['Contents/MacOS/bun'] ?? 'bun';

  const all: Files = {
    ...ELECTROBUN_ONLY,
    ...BACKEND_FILES,
    ...files,
    'Contents/MacOS/bun': bun,
    'Contents/Resources/build.json': JSON.stringify({
      mainProcess: 'bun',
      visorBuild: PAYLOAD_VERSION,
      visorRuntime: describeRuntime(typeof bun === 'string' ? Buffer.from(bun) : bun),
    }),
  };

  for (const [path, contents] of Object.entries(all)) {
    const target = join(app, path);

    await mkdir(dirname(target), { recursive: true });
    await Bun.write(target, contents);

    if (path.startsWith('Contents/MacOS/')) await chmod(target, 0o755);
  }

  return app;
};
