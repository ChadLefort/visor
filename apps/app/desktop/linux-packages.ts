import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

export const LINUX_PACKAGE = 'visor-desktop';

const desktopEntry = (title: string, name: string) => `[Desktop Entry]
Type=Application
Name=${title}
Comment=Local development dashboard
Exec=/opt/${name}/bin/launcher
Icon=${name}
Categories=Development;
Terminal=false
`;

/** nFPM's configuration: the app in /opt, with its app menu entry and icon. */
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
      { src: app, dst: `/opt/${name}`, type: 'tree' },
      { src: entry, dst: `/usr/share/applications/${name}.desktop` },
      { src: icon, dst: `/usr/share/icons/hicolor/512x512/apps/${name}.png` },
    ],
  };
};

type PackageFiles = {
  /** The staged Linux app folder, with bin and Resources. */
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

/** Packs the Linux app as a .deb, an .rpm and an Arch package with nFPM, returning their paths. */
export const buildLinuxPackages = async ({ title, destination, run, ...files }: PackageOptions) => {
  const nfpm = Bun.which('nfpm');

  if (!nfpm) throw new Error('Building the Linux packages needs nfpm.');

  const work = await mkdtemp(join(tmpdir(), 'visor-packages-'));
  const built = join(work, 'built');

  try {
    const entry = join(work, 'entry.desktop');
    const config = join(work, 'nfpm.yaml');

    await Bun.write(entry, desktopEntry(title, LINUX_PACKAGE));
    // The packages keep each file's mode, and the build's folders are private to whoever built
    // them, so everything is opened up to every user before it goes in. Only root writes /opt.
    await run(['chmod', '-R', 'u=rwX,go=rX', files.app, files.icon, entry]);
    // JSON is YAML, so nFPM reads it as is.
    await Bun.write(config, JSON.stringify(packageConfig({ ...files, entry })));
    await mkdir(built);

    for (const packager of PACKAGERS)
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

    const names = await readdir(built);

    await Promise.all(
      names.map((name) => Bun.write(join(destination, name), Bun.file(join(built, name)))),
    );

    return names.map((name) => join(destination, name));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
};
