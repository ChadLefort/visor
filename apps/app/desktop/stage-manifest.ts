import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import * as z from 'zod';

import { AppManifestSchema } from '../../../packages/shared/src/build/app-manifest';
// Hutch's config bundler cannot resolve workspace package aliases.
import { DESKTOP_RUNTIME } from '../../../packages/shared/src/build/desktop-runtime';
import { RESOURCE_PACKAGES } from '../src/build/server-externals';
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

// The Electrobun host loads these packages outside the backend bundle.
export const HOST_PACKAGES = [
  'better-auth',
  'drizzle-orm',
  '@internationalized/date',
  '@logtape/logtape',
  '@logtape/redaction',
  'proper-lockfile',
  'zod',
] as const;

// The Code view's TypeScript language server: the native tsc that typescript installs for this
// platform, with the lib declarations it loads from beside itself. typescript itself only finds it.
export const LANGUAGE_SERVER = `@typescript/typescript-${process.platform}-${process.arch}`;

// Pi Durable (@opentelemetry/api), discord.js (zlib-sync) and the proxy agents' Negotiate auth
// (kerberos) catch these missing optional integrations themselves, and unzipper loads its S3 source
// (@aws-sdk/client-s3) only when asked to open one, which Visor never does.
export const OPTIONAL_RUNTIME_IMPORTS = new Set([
  '@opentelemetry/api',
  'zlib-sync',
  'kerberos',
  '@aws-sdk/client-s3',
]);

export const stageRelease = () => ({
  title: release.title,
  skills: release.skills,
  manifest: AppManifestSchema.parse(release),
});

export const PACKAGE_NAME = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;

const WorkspaceRootSchema = z.object({ workspaces: z.array(z.string()).default([]) });

const WorkspacePackageSchema = z.object({ name: z.string().regex(PACKAGE_NAME) });

const DependencyManifestSchema = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  optionalDependencies: z.record(z.string(), z.string()).default({}),
});

export const workspacePackages = async (project: string) => {
  const metadata = WorkspaceRootSchema.parse(await Bun.file(join(project, 'package.json')).json());
  const packages = new Map<string, string>();

  for (const pattern of metadata.workspaces) {
    for await (const manifest of new Bun.Glob(`${pattern}/package.json`).scan({ cwd: project })) {
      const parsed = WorkspacePackageSchema.safeParse(
        await Bun.file(join(project, manifest)).json(),
      );

      if (!parsed.success) throw new Error('Invalid workspace package name.');

      const { name } = parsed.data;

      if (packages.has(name)) throw new Error(`Duplicate workspace: ${name}`);

      packages.set(name, dirname(manifest));
    }
  }

  return packages;
};

export const APP = 'apps/app';

// oxlint-disable-next-line visor/comments
// The app's directory also holds its build output and local data, so only these paths are staged.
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

export const runtimePackages = async (repository: string) => {
  const locations = ['', ...(await workspacePackages(repository)).values()];

  const metadata = await Promise.all(
    locations.map(async (location) =>
      DependencyManifestSchema.parse(
        await Bun.file(join(repository, location, 'package.json')).json(),
      ),
    ),
  );

  const declarations: Record<string, string> = {};

  for (const data of metadata) {
    Object.assign(declarations, data.dependencies, data.optionalDependencies);
  }

  // Copilot's language server is downloaded on request instead; see lsp/copilot.ts.
  const names = [...RESOURCE_PACKAGES, ...HOST_PACKAGES];

  for (const name of names) {
    const declared = declarations[name];

    if (!declared || declared.startsWith('workspace:')) {
      throw new Error(`Runtime package is not a declared dependency: ${name}`);
    }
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
