// The desktop app's bundle as its build writes it and the backend, installer and CLI read it.

// launcher.c keeps native copies of the bundle identifier (desktop/identity.test.ts checks them).
export const APP_NAME = 'Visor';
export const MAC_APP = `${APP_NAME}.app`;
export const BUNDLE_ID = 'dev.visor.desktop';

export const DEFAULT_APPLICATIONS = '/Applications';

/** A private profile's database, in its root folder. */
export const PROFILE_DATABASE = 'state.sqlite';

/** Paths inside the app's resources, the `app` folder `bundleLayout` names. */
export const DESKTOP_RUNTIME = {
  daemon: 'server/shared-backend.js',
  cli: 'server/backend-cli.js',
  ssr: 'server/server.js',
  client: 'client',
  /** The wall frame's page, served at `/frame/`. */
  frame: 'frame',
  /** The CLIs built into the app, `visor` among them. */
  tools: 'bin',
  /** The bundled visor that `bin/visor` starts with the app's runtime. */
  visorBundle: 'visor-cli',
  skills: 'skills',
  /** What the build says about itself; see `app-manifest`. */
  manifest: 'app.json',
  helpers: {
    notifier: 'notifier',
    background: APP_NAME,
    agentDesktop: 'agent-desktop',
    agentDesktopMac: 'agent-desktop-macos-helper',
  },
  /** Tells the daemon its environment is already the one to run with, so it skips the login shell. */
  ownerEnvironmentReady: '--owner-environment-ready',
} as const;

/** The platforms the desktop app builds for, named as Electrobun names its artifacts. */
export type DesktopPlatform = 'macos-arm64' | 'linux-x64';

/** The platform this build runs on, since Electrobun only builds for its own host. */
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
  /** The app's own files, where `DESKTOP_RUNTIME` paths start. */
  app: `${resources}/app`,
  /** The Bun the build recorded, which runs the backend. */
  bun: `${binaries}/bun`,
});

/** Where Electrobun puts the app and its parts, relative to the folder the archive unpacks into. */
export const bundleLayout = (platform: DesktopPlatform) =>
  platform === 'macos-arm64'
    ? layout(
        MAC_APP,
        'Contents/MacOS',
        'Contents/Resources',
        `stable-macos-arm64-${MAC_APP}.tar.zst`,
      )
    : layout(APP_NAME, 'bin', 'Resources', `stable-linux-x64-${APP_NAME}.tar.zst`);
