import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LINUX_APP_DIRECTORY, LINUX_PACKAGE } from '@visor/shared/build/desktop-runtime';

const PACKAGERS = ['deb', 'rpm', 'archlinux'] as const;

type Packager = (typeof PACKAGERS)[number];

// What the app links against beyond the base system, in each family's names: WebKitGTK and GTK draw
// the window, AppIndicator its tray, NSS, CUPS, ALSA and GBM serve CEF's browser pane, libnotify the
// notifications, and git every worktree.
const DEPENDS: Record<Packager, string[]> = {
  deb: [
    'libwebkit2gtk-4.1-0',
    'libgtk-3-0t64 | libgtk-3-0',
    'libayatana-appindicator3-1',
    'libnss3',
    'libcups2t64 | libcups2',
    'libasound2t64 | libasound2',
    'libgbm1',
    'libnotify4',
    'git',
  ],
  rpm: [
    'webkit2gtk4.1',
    'gtk3',
    'libayatana-appindicator-gtk3',
    'nss',
    'cups-libs',
    'alsa-lib',
    'mesa-libgbm',
    'libnotify',
    'git',
  ],
  archlinux: [
    'webkit2gtk-4.1',
    'gtk3',
    'libayatana-appindicator',
    'nss',
    'libcups',
    'alsa-lib',
    'mesa',
    'libnotify',
    'git',
  ],
};

const desktopEntry = (title: string) => `[Desktop Entry]
Type=Application
Name=${title}
Comment=Local development dashboard
Exec=${LINUX_APP_DIRECTORY}/bin/launcher
Icon=${LINUX_PACKAGE}
Categories=Development;
Terminal=false
`;

const packageConfig = ({ app, icon, entry, version }: PackageFiles) => {
  const name = LINUX_PACKAGE;

  return {
    name,
    arch: 'amd64',
    platform: 'linux',
    version,
    maintainer: 'Chad Lefort',
    description: 'Local development dashboard',
    // Only sandboxed crons need it: apt and dnf install it by default, and pacman lists it as
    // optional.
    recommends: ['bubblewrap'],
    overrides: Object.fromEntries(
      PACKAGERS.map((packager) => [packager, { depends: DEPENDS[packager] }]),
    ),
    deb: { compression: 'zstd' },
    rpm: { compression: 'zstd' },
    contents: [
      { src: app, dst: LINUX_APP_DIRECTORY, type: 'tree' },
      { src: entry, dst: `/usr/share/applications/${name}.desktop` },
      { src: icon, dst: `/usr/share/icons/hicolor/512x512/apps/${name}.png` },
    ],
  };
};

type PackageFiles = {
  app: string;
  icon: string;
  entry: string;
  version: string;
};

type PackageOptions = Omit<PackageFiles, 'entry'> & {
  title: string;
  destination: string;
  run: (command: string[]) => Promise<void>;
};

export const buildLinuxPackages = async ({ title, destination, run, ...files }: PackageOptions) => {
  const nfpm = Bun.which('nfpm');

  if (!nfpm) throw new Error('Building the Linux packages needs nfpm.');

  const work = await mkdtemp(join(tmpdir(), 'visor-packages-'));
  const built = join(work, 'built');

  try {
    const entry = join(work, 'entry.desktop');
    const config = join(work, 'nfpm.yaml');

    await Bun.write(entry, desktopEntry(title));
    // oxlint-disable-next-line visor/comments
    // The packages keep each file's mode, and the build's directories are private to whoever built
    // them, so everything is opened up to every user before it goes in. Only root writes /opt.
    await run(['chmod', '-R', 'u=rwX,go=rX', files.app, files.icon, entry]);
    // JSON is YAML, so nFPM reads it as is.
    await Bun.write(config, JSON.stringify(packageConfig({ ...files, entry })));
    await mkdir(built);

    for (const packager of PACKAGERS) {
      await run([
        nfpm,
        'package',
        '--config',
        config,
        '--packager',
        packager,
        '--target',
        `${built}/`,
      ]);
    }

    const names = await readdir(built);

    await Promise.all(
      names.map((name) => Bun.write(join(destination, name), Bun.file(join(built, name)))),
    );

    return names.map((name) => join(destination, name));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
};
