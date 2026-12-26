// oxlint-disable-next-line visor/comments -- these only build or check Visor, or run phone simulators, and Copilot's server is downloaded when it's asked for
const LEFT_OUT = new Set([
  '@esbuild-kit/core-utils',
  '@esbuild-kit/esm-loader',
  '@sentry/bundler-plugins',
  'bun-types',
  'drizzle-kit',
  'esbuild',
  'expo-device-hub',
  'libsql',
  'lightningcss',
  'node-datachannel',
  'prettier',
  'react-devtools-core',
  'rolldown',
  'sentry',
  'sharp',
  'tsx',
]);

const LEFT_OUT_SCOPE = /^@(?:babel|esbuild|img|libsql|node-datachannel|rolldown|types)\//;
const LEFT_OUT_BUILD = /^(?:@github\/copilot-language-server|lightningcss)-/;

export const shipsPackage = (name: string) =>
  !LEFT_OUT.has(name) && !LEFT_OUT_SCOPE.test(name) && !LEFT_OUT_BUILD.test(name);

const PACKAGE = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g;
const OTHER_APP = /^apps\/(?!app\/|cli\/)[^/]+\/(?!package\.json$)/;
const WINDOWS_APP = 'apps/app/desktop/windows/';
const TEST = /\.(?:test|browser|stories|bench)\.tsx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;

// oxlint-disable-next-line visor/comments -- Bun warns on the terminal, over the UI, when a file it built has lost its map
const NEEDS_MAP = '@opentui/';

export const ships = (path: string) => {
  const packages = [...path.matchAll(PACKAGE)].map(([, name = '']) => name);

  if (!packages.every(shipsPackage)) return false;

  if (path.endsWith('.map')) return packages.some((name) => name.startsWith(NEEDS_MAP));

  if (!packages.length) {
    return !OTHER_APP.test(path) && !path.startsWith(WINDOWS_APP) && !TEST.test(path);
  }

  // oxlint-disable-next-line visor/comments -- TypeScript's language server reads the declarations it comes with
  return !DECLARATION.test(path) || packages.some((name) => name.startsWith('@typescript/'));
};
