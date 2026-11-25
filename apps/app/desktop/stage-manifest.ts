import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import * as z from 'zod';

import { AppManifestSchema } from '../../../packages/shared/src/app-manifest';
// Hutch's config bundler cannot resolve workspace package aliases.
import { DESKTOP_RUNTIME } from '../../../packages/shared/src/desktop-runtime';
import release from './release.json';
import { STAGED } from './stage-layout';

export const STAGE_RESOURCES = {
  [STAGED.server]: 'server',
  [STAGED.client]: DESKTOP_RUNTIME.client,
  [STAGED.frame]: DESKTOP_RUNTIME.frame,
  [STAGED.licenses]: 'licenses',
  [STAGED.nodeModules]: 'node_modules',
  [STAGED.packageJson]: 'package.json',
  [STAGED.bin]: DESKTOP_RUNTIME.tools,
  [STAGED.visorBundle]: DESKTOP_RUNTIME.visorBundle,
};

const runtimeSources = {
  [DESKTOP_RUNTIME.daemon]: 'src/server/local-backend/daemon.ts',
  [DESKTOP_RUNTIME.cli]: 'src/server/local-backend/cli.ts',
  [DESKTOP_RUNTIME.ssr]: 'server-ssr/server.js',
} as const;

export const RUNTIME_ENTRIES = Object.entries(runtimeSources).map(([output, source]) => ({
  output,
  source,
  generated: `${basename(source).replace(/\.[^.]+$/, '')}.js`,
}));

// These packages load workers, native libraries or other files beside their JavaScript.
const RESOURCE_PACKAGES = [
  '@devcontainers/cli',
  '@earendil-works/chord',
  '@earendil-works/pi-ai',
  // Runs Claude Code with an MCP config it loads from beside its source.
  '@earendil-works/pi-claude-code',
  '@earendil-works/pi-codemode',
  '@earendil-works/pi-coding-agent',
  '@earendil-works/pi-durable',
  '@earendil-works/pi-mcp',
  '@ff-labs/fff-bun',
  'discord.js',
  'editorconfig',
  // Runs as its own process for the device panel, with native helpers beside its JavaScript.
  'expo-device-hub',
  // Starts Google's server through a supervisor script, and reads its signed release list, both
  // from beside its source.
  'pi-antigravity-acp-provider',
  'typescript',
];

// The Electrobun host loads these packages outside the backend bundle.
const HOST_PACKAGES = [
  'better-auth',
  'drizzle-orm',
  '@internationalized/date',
  '@logtape/logtape',
  '@logtape/redaction',
  'proper-lockfile',
  'zod',
];

// Pi Durable (@opentelemetry/api), discord.js (zlib-sync) and the proxy agents' Negotiate auth
// (kerberos) catch these missing optional integrations themselves.
export const OPTIONAL_RUNTIME_IMPORTS = new Set(['@opentelemetry/api', 'zlib-sync', 'kerberos']);

/** The release: its title, the skills setup offers, and the manifest its `app.json` carries. */
export const stageRelease = () => ({
  title: release.title,
  skills: release.skills,
  manifest: AppManifestSchema.parse(release),
});

/** An npm package name, scoped or not, as package.json and import specifiers spell it. */
export const PACKAGE_NAME = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;

export const workspacePackages = async (project: string) => {
  const metadata = await Bun.file(join(project, 'package.json')).json();
  const packages = new Map<string, string>();

  for (const pattern of metadata.workspaces ?? []) {
    for await (const manifest of new Bun.Glob(`${pattern}/package.json`).scan({ cwd: project })) {
      const data = await Bun.file(join(project, manifest)).json();

      if (typeof data.name !== 'string' || !PACKAGE_NAME.test(data.name))
        throw new Error('Invalid workspace package name.');

      if (packages.has(data.name)) throw new Error(`Duplicate workspace: ${data.name}`);

      packages.set(data.name, dirname(manifest));
    }
  }

  return packages;
};

/** The app folder inside the repository, which the stage builds in. */
export const APP = 'apps/app';

/**
 * What the stage copies from the repository root, at the same paths: the workspace's own files, the
 * app's sources and config, and every other workspace whole. The app's folder also holds its build
 * output and local data, so only these parts of it go.
 */
export const stageInputs = async (repository: string) => [
  ...new Set([
    `${APP}/src`,
    `${APP}/desktop`,
    `${APP}/electrobun.config.ts`,
    `${APP}/hutch.config.ts`,
    `${APP}/vite.config.ts`,
    `${APP}/tsconfig.json`,
    `${APP}/bunfig.toml`,
    `${APP}/package.json`,
    'tsconfig.json',
    'tsconfig.base.json',
    'bunfig.toml',
    'package.json',
    'bun.lock',
    ...[...(await workspacePackages(repository)).values()].filter((path) => path !== APP),
  ]),
];

/** What the desktop app loads from node_modules, declared across the workspace at `repository`. */
export const runtimePackages = async (repository: string) => {
  const locations = ['', ...(await workspacePackages(repository)).values()];

  const metadata = await Promise.all(
    locations.map((location) => Bun.file(join(repository, location, 'package.json')).json()),
  );

  const declarations: Record<string, string> = Object.assign(
    {},
    ...metadata.map((data) => ({
      ...data.dependencies,
      ...data.optionalDependencies,
    })),
  );

  // Copilot's language server is downloaded on request instead; see lsp/copilot.ts.
  const names = [...RESOURCE_PACKAGES, ...HOST_PACKAGES];

  for (const name of names) {
    const declared = declarations[name];

    if (!declared || declared.startsWith('workspace:'))
      throw new Error(`Runtime package is not a declared dependency: ${name}`);
  }

  return names;
};

const ManifestSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      bytes: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
});

type StageManifest = z.infer<typeof ManifestSchema>;

const manifestPath = (artifact: string) => join(artifact, 'manifest.json');

export const writeStageManifest = (artifact: string, manifest: StageManifest) =>
  Bun.write(manifestPath(artifact), JSON.stringify(manifest, null, 2));

export const readStageManifest = async (artifact: string) => {
  const path = manifestPath(artifact);

  if (!(await lstat(path)).isFile()) throw new Error('Invalid desktop staging manifest.');

  const manifest = ManifestSchema.safeParse(await Bun.file(path).json());

  if (!manifest.success) throw new Error('Invalid desktop staging manifest.');

  return manifest.data;
};
