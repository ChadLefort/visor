// Each download Visor publishes, what its code is built from, and so what third-party code it carries.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runtimePackages } from '../../apps/app/desktop/stage-manifest';
import {
  adaptedKiosk,
  androidLibraries,
  bunRuntime,
  desktopComponents,
  type Entry,
  fonts,
} from './components';
import { readLicense } from './licenses';
import { createInstall, type Platform, reachedPackages, type Shipped } from './packages';

export type Download = {
  /** Where its notices file is written, from the repository root. */
  file: string;
  title: string;
  /** Where the file travels in the download. */
  where: string;
  entries: Entry[];
};

const MAC: Platform = { os: 'darwin', cpu: 'arm64' };
const LINUX: Platform = { os: 'linux', cpu: 'x64', libc: 'glibc' };
const BROWSER: Platform = { os: 'browser', cpu: 'none' };

const CLI_ENTRIES = ['apps/cli/src/index.ts'];
const FRAME_ENTRIES = ['apps/frame/src/main.tsx'];

const EXTENSION_ENTRIES = [
  'apps/browser-extension/src/worker.ts',
  'apps/browser-extension/src/popup.tsx',
];

const APP_ENTRIES = [
  'apps/app/src/server.ts',
  'apps/app/src/router.tsx',
  'apps/app/src/server/local-backend/daemon.ts',
  'apps/app/src/server/local-backend/cli.ts',
  'apps/app/desktop/main.ts',
];

const FRAME_FONTS = ['Roboto-OFL.txt', 'JetBrainsMono-OFL.txt'];

// Electrobun's npm package is only the bootstrap that fetches its release, which is listed apart.
const LISTED_APART = new Set(['electrobun']);

// Pi's packages are MIT but ship without the text; the repository keeps it from Pi's source.
const PI_TEXT = 'tooling/notices/texts/Pi-MIT.txt';

const appRoutes = (root: string) =>
  [...new Bun.Glob('apps/app/src/routes/**/*.tsx').scanSync({ cwd: root })]
    .filter((file) => !/\.(?:test|browser|fixture|stories)\.tsx$/.test(file))
    .sort();

/** Reads what a download's code and copies carry, one entry per package and version. */
const createReader = (root: string) => {
  const install = createInstall(root);
  const pi = { file: 'Pi-MIT.txt', text: readFileSync(join(root, PI_TEXT), 'utf8').trim() };
  const fallback = (name: string) => (name.startsWith('@earendil-works/') ? pi : undefined);

  const bundled = (entries: string[], platforms: Platform[], stops = new Set<string>()) => {
    const folders = [...reachedPackages(root, entries, stops)];

    return [
      ...folders.map((folder) => install.installed(folder)),
      ...folders.flatMap((folder) => install.platformBuilds(folder, platforms)),
    ];
  };

  const whole = (names: string[], platforms: Platform[]) => {
    const copied = install.closure(names, '');

    return [
      ...copied,
      ...copied.flatMap((item) => install.platformBuilds(item.folder, platforms)),
      // The app's own optional dependencies are the platform builds it copies, like Copilot's server.
      ...install.platformBuilds('apps/app', platforms),
    ].map((item) => ({ ...item, whole: true }));
  };

  const licensed = (items: Shipped[]): Entry[] => {
    const merged = new Map<string, Shipped>();

    for (const item of items) {
      if (LISTED_APART.has(item.name)) continue;

      const key = `${item.name}@${item.version}`;
      const known = merged.get(key);

      merged.set(key, {
        ...item,
        whole: item.whole || Boolean(known?.whole),
        platforms: item.platforms ?? known?.platforms,
      });
    }

    return [...merged.values()].map((item) => ({
      ...readLicense(root, item, fallback),
      ...(item.platforms ? { platforms: item.platforms } : {}),
      whole: item.whole,
    }));
  };

  /** Packages a download carries a copy of without importing them, like the icons it draws. */
  const named = (names: string[]) => names.map((name) => install.installed(`node_modules/${name}`));

  return { bundled, whole, named, licensed };
};

type Reader = ReturnType<typeof createReader>;

/** The desktop app: the server, client and frame bundles, what it copies whole, its CLI and runtime. */
const desktop = async (root: string, reader: Reader): Promise<Download> => {
  const platforms = [MAC, LINUX];

  // Copilot's language server is one platform build per platform, which `whole` adds.
  const roots = [
    ...new Set([
      ...(await runtimePackages(root, 'macos-arm64')),
      ...(await runtimePackages(root, 'linux-x64')),
    ]),
  ].filter((name) => !name.startsWith('@github/copilot-language-server-'));

  const items = [
    ...reader.bundled([...APP_ENTRIES, ...appRoutes(root)], platforms, new Set(roots)),
    ...reader.bundled([...CLI_ENTRIES, ...FRAME_ENTRIES], platforms),
    ...reader.whole(roots, platforms),
  ];

  return {
    file: 'apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md',
    title: 'the Visor desktop app for macOS and Linux',
    where: 'the app’s `licenses` folder',
    entries: [...desktopComponents(root), ...reader.licensed(items)],
  };
};

/** Every download, in the order the root notices list them. */
export const downloads = async (root: string): Promise<Download[]> => {
  const reader = createReader(root);

  return [
    await desktop(root, reader),
    {
      file: 'apps/cli/src/THIRD-PARTY-NOTICES.md',
      title: 'the `visor` CLI',
      where: 'the binary, which prints it with `visor licenses`',
      entries: [bunRuntime(root), ...reader.licensed(reader.bundled(CLI_ENTRIES, [MAC, LINUX]))],
    },
    {
      file: 'apps/browser-extension/THIRD-PARTY-NOTICES.md',
      title: 'the Visor browser extension',
      where: 'the extension’s folder',
      entries: [
        ...fonts(root, FRAME_FONTS),
        ...reader.licensed(reader.bundled(EXTENSION_ENTRIES, [BROWSER])),
      ],
    },
    {
      file: 'apps/frame/android/src/main/assets/THIRD-PARTY-NOTICES.md',
      title: 'the Visor Frame Android app',
      where: 'the APK’s assets',
      entries: [
        ...androidLibraries(root),
        adaptedKiosk(),
        // tools/generate.ts draws the app's icons from lucide-react's.
        ...reader.licensed(reader.named(['lucide-react'])),
        ...fonts(root, FRAME_FONTS),
      ],
    },
  ];
};
