import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runtimePackages, workspacePackages } from '@visor/app/desktop/stage-manifest';
import { shipsPackage } from '@visor/app/desktop/terminal-package/shipped';
import * as z from 'zod/mini';

import {
  adaptedKiosk,
  androidLibraries,
  bunRuntime,
  desktopComponents,
  fonts,
  iosLibraries,
  logos,
  marks,
  skills,
  windowsComponents,
} from './components';
import type { Entry } from './components';
import { readLicense } from './licenses';
import { createInstall, reachedPackages } from './packages';
import type { Platform, Shipped } from './packages';

export type Download = {
  file: string;
  title: string;
  where: string;
  entries: Entry[];
};

const MAC: Platform = { os: 'darwin', cpu: 'arm64' };
const LINUX: Platform = { os: 'linux', cpu: 'x64', libc: 'glibc' };
const TERMINAL: Platform[] = [MAC, LINUX, { ...LINUX, cpu: 'arm64' }];
const WINDOWS: Platform = { os: 'win32', cpu: 'x64' };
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

const WINDOWS_ENTRIES = ['apps/app/desktop/windows/main.ts'];

const FRAME_FONTS = ['Roboto-OFL.txt', 'JetBrainsMono-OFL.txt'];
const NERD_FONTS = ['JetBrainsMono-OFL.txt', 'NerdFonts-LICENSE.txt'];

// Electrobun's npm package is only the bootstrap that fetches its release, which is listed apart.
const LISTED_APART = new Set(['electrobun']);

// Pi's packages are MIT but ship without the text; the repository keeps it from Pi's source.
const PI_TEXT = 'tooling/notices/texts/Pi-MIT.txt';

const appRoutes = (root: string) =>
  [...new Bun.Glob('apps/app/src/routes/**/*.tsx').scanSync({ cwd: root })]
    .filter((file) => !/\.(?:test|browser|fixture|stories)\.tsx$/.test(file))
    .sort();

const createReader = (root: string) => {
  const install = createInstall(root);
  const pi = { file: 'Pi-MIT.txt', text: readFileSync(join(root, PI_TEXT), 'utf8').trim() };
  const fallback = (name: string) => (name.startsWith('@earendil-works/') ? pi : undefined);

  const bundled = (entries: string[], platforms: Platform[], stops = new Set<string>()) => {
    const directories = [...reachedPackages(root, entries, stops)];

    return [
      ...directories.map((directory) => install.installed(directory)),
      ...directories.flatMap((directory) => install.platformBuilds(directory, platforms)),
    ];
  };

  const whole = (names: string[], platforms: Platform[], from = '') => {
    const copied = install.closure(names, from);

    return [
      ...copied,
      ...copied.flatMap((item) => install.platformBuilds(item.folder, platforms)),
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

  const named = (names: string[]) => names.map((name) => install.installed(`node_modules/${name}`));

  return { bundled, whole, named, licensed };
};

type Reader = ReturnType<typeof createReader>;

const desktop = async (root: string, reader: Reader): Promise<Download> => {
  const platforms = [MAC, LINUX];

  const roots = await runtimePackages(root);

  const items = [
    ...reader.bundled([...APP_ENTRIES, ...appRoutes(root)], platforms, new Set(roots)),
    ...reader.bundled([...CLI_ENTRIES, ...FRAME_ENTRIES], platforms),
    ...reader.whole(roots, platforms),
  ];

  return {
    file: 'apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md',
    title: 'the Visor desktop app for macOS and Linux',
    where: 'the app’s `licenses` directory',
    entries: [...desktopComponents(root), ...reader.licensed(items)],
  };
};

const DependenciesSchema = z.object({
  dependencies: z._default(z.record(z.string(), z.string()), {}),
});

const terminalWorkspaces = async (root: string) => {
  const all = await workspacePackages(root);
  const found = new Map<string, string[]>();
  const queue = ['@visor/app', '@visor/cli'];

  for (let name = queue.pop(); name; name = queue.pop()) {
    const directory = all.get(name);

    if (!directory || found.has(directory)) continue;

    const { dependencies } = DependenciesSchema.parse(
      JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8')),
    );

    const names = Object.keys(dependencies);

    found.set(
      directory,
      names.filter((dependency) => !all.has(dependency)),
    );
    queue.push(...names);
  }

  return found;
};

const terminal = async (root: string, reader: Reader): Promise<Download> => {
  const items = [...(await terminalWorkspaces(root))].flatMap(([directory, names]) =>
    reader.whole(names, TERMINAL, directory),
  );

  return {
    file: 'apps/app/desktop/terminal-package/licenses/THIRD-PARTY-NOTICES.md',
    title: 'Visor for the terminal, which also runs in VMs',
    where: 'the download’s `licenses` directory',
    entries: [
      bunRuntime(root),
      ...fonts(root),
      ...skills(root),
      ...marks(root),
      ...reader.licensed(items.filter(({ name }) => shipsPackage(name))),
    ],
  };
};

export const downloads = async (root: string): Promise<Download[]> => {
  const reader = createReader(root);

  return [
    await desktop(root, reader),
    {
      file: 'apps/app/desktop/windows/package/licenses/THIRD-PARTY-NOTICES.md',
      title: 'the Visor desktop app for Windows',
      where: 'the app’s `licenses` directory',
      entries: [
        ...windowsComponents(root),
        ...reader.licensed(reader.bundled(WINDOWS_ENTRIES, [WINDOWS])),
      ],
    },
    await terminal(root, reader),
    {
      file: 'apps/cli/src/licenses/THIRD-PARTY-NOTICES.md',
      title: 'the `visor` CLI',
      where: 'the binary, which prints it with `visor licenses`',
      entries: [
        bunRuntime(root),
        ...fonts(root, NERD_FONTS),
        ...reader.licensed(reader.bundled(CLI_ENTRIES, [MAC, LINUX])),
      ],
    },
    {
      file: 'apps/browser-extension/THIRD-PARTY-NOTICES.md',
      title: 'the Visor browser extension',
      where: 'the extension’s directory',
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
    {
      file: 'packages/apple/VisorUI/Licenses/THIRD-PARTY-NOTICES.md',
      title: 'the Visor apps for iPhone and Mac',
      where: 'the app, under Settings, Open-source notices',
      entries: [
        ...iosLibraries(root),
        // tooling/ios/ios-icon-sets.ts draws the apps' icons from these.
        ...logos(root),
        ...reader.licensed(reader.named(['lucide-react', '@pierre/trees'])),
        ...fonts(root, NERD_FONTS),
      ],
    },
  ];
};
