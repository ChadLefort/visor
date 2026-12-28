export const APP_NAME = 'Visor';
export const MAC_APP = `${APP_NAME}.app`;
export const WEB_APP_NAME = 'Visor Web';
export const WEB_MAC_APP = `${WEB_APP_NAME}.app`;
export const BUNDLE_ID = 'dev.visor.desktop';

export const macDmgName = (version: string) => `${APP_NAME}-${version}.dmg`;
export const windowsZipName = (version: string) => `${APP_NAME}-${version}-windows-x64.zip`;

export const windowsSilentName = (version: string) =>
  `${APP_NAME}-${version}-windows-x64-silent.exe`;

// oxlint-disable-next-line visor/comments -- Electrobun's installer builds these names itself
/** What the silent installer downloads from its own release: which build that is, and the app. */
export const WINDOWS_DOWNLOADS = {
  manifest: 'stable-win-x64-update.json',
  app: `stable-win-x64-${APP_NAME}.tar.zst`,
};

// oxlint-disable-next-line visor/comments -- macOS keeps permissions by bundle identifier
/** `MAC_APP`, the Mac app a release ships. `BUNDLE_ID` is `WEB_MAC_APP`'s, which `desktop:install` builds. */
export const NATIVE_BUNDLE_ID = 'dev.visor.native';
export const NATIVE_KEYCHAIN_SERVICE = 'visor.native';

export const DEFAULT_APPLICATIONS = '/Applications';

export const LINUX_PACKAGE = 'visor-desktop';
export const LINUX_PACKAGES = ['apt', 'dnf', 'pacman'] as const;

export type LinuxPackage = (typeof LINUX_PACKAGES)[number];

export const LINUX_APP_DIRECTORY = `/opt/${LINUX_PACKAGE}`;

export const linuxPackageName = {
  deb: (version: string) => `${LINUX_PACKAGE}_${version}_amd64.deb`,
  rpm: (version: string) => `${LINUX_PACKAGE}-${version}-1.x86_64.rpm`,
  arch: (version: string) => `${LINUX_PACKAGE}-${version}-1-x86_64.pkg.tar.zst`,
};

export const PROFILE_DATABASE = 'state.sqlite';

export const LOCAL_LAUNCH_ERRORS = [
  'newer-backend',
  'refused',
  'start-failed',
  'no-claim',
] as const;

export type LocalLaunchErrorCode = (typeof LOCAL_LAUNCH_ERRORS)[number];

// oxlint-disable-next-line visor/comments -- CDP port is an outside protocol contract
/** The desktop app's browser pane serves CDP here on loopback. */
export const DESKTOP_DEBUG_PORT = 9433;

export const DESKTOP_RUNTIME = {
  daemon: 'server/shared-backend.js',
  daemonBinary: 'server/visor-backend',
  daemonProgram: 'server/visor-backend.aot',
  cli: 'server/backend-cli.js',
  ssr: 'server/server.js',
  client: 'client',
  frame: 'frame',
  tools: 'bin',
  visorBundle: 'visor-cli',
  skills: 'skills',
  manifest: 'app.json',
  helpers: {
    bun: 'bun',
    notifier: 'notifier',
    background: APP_NAME,
    agentDesktop: 'agent-desktop',
    agentDesktopMac: 'agent-desktop-macos-helper',
  },
  ownerEnvironmentReady: '--owner-environment-ready',
} as const;

// oxlint-disable-next-line visor/comments -- Bun runs a program file only through this flag, given first
/**
 * What Bun needs ahead of the backend's own arguments to run the one at `path`: a script, or the
 * app's compiled program, which has no Bun of its own. A checkout's is an executable and needs none.
 */
export const daemonArguments = (path: string) => {
  if (path.endsWith('.aot')) return ['--aot-program-file', path];

  return /\.(?:[cm]?js|[cm]?ts)$/.test(path) ? ['--no-env-file', path] : undefined;
};

export type DesktopPlatform = 'macos-arm64' | 'linux-x64';

// oxlint-disable-next-line visor/comments
// Electrobun only builds for its own host.
export const desktopPlatform = (): DesktopPlatform => {
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'macos-arm64';

  if (process.platform === 'linux' && process.arch === 'x64') return 'linux-x64';

  throw new Error('The desktop app builds on macOS arm64 or Linux x64.');
};

const layout = (bundle: string, binaries: string, resources: string, archive: string) => ({
  bundle,
  archive,
  binaries,
  resources,
  app: `${resources}/app`,
  bun: `${binaries}/${DESKTOP_RUNTIME.helpers.bun}`,
  backend: `${resources}/app/${DESKTOP_RUNTIME.daemonProgram}`,
});

export const desktopAppName = (platform: string) =>
  platform === 'darwin' ? WEB_APP_NAME : APP_NAME;

export const bundleLayout = (platform: DesktopPlatform) =>
  platform === 'macos-arm64'
    ? layout(
        WEB_MAC_APP,
        'Contents/MacOS',
        'Contents/Resources',
        // oxlint-disable-next-line visor/comments -- Electrobun drops spaces from an archive's name, not from the app's
        `stable-macos-arm64-${WEB_MAC_APP.replaceAll(' ', '')}.tar.zst`,
      )
    : layout(APP_NAME, 'bin', 'Resources', `stable-linux-x64-${APP_NAME}.tar.zst`);
