import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import * as z from 'zod/mini';

import { packageOf } from '../lint/package-boundaries';
import { specifiers } from '../test-lanes/import-graph';

export type Platform = { os: string; cpu: string; libc?: string };

const PlatformsSchema = z.optional(z.union([z.string(), z.array(z.string())]));

const LockMetaSchema = z.object({
  os: PlatformsSchema,
  cpu: PlatformsSchema,
  libc: PlatformsSchema,
});

type LockMeta = z.infer<typeof LockMetaSchema>;

const LockSchema = z.object({
  packages: z.record(
    z.string(),
    z.pipe(
      z.tuple([z.string()], z.unknown()),
      z.transform(([id, , meta]) => ({ id, meta: LockMetaSchema.safeParse(meta).data })),
    ),
  ),
});

const NamesSchema = z.catch(z.record(z.string(), z.unknown()), {});

const PackageSchema = z.object({
  name: z.unknown(),
  version: z.unknown(),
  dependencies: NamesSchema,
  optionalDependencies: NamesSchema,
  peerDependencies: NamesSchema,
  peerDependenciesMeta: z.catch(
    z.record(z.string(), z.catch(z.object({ optional: z.optional(z.unknown()) }), {})),
    {},
  ),
});

export type Shipped = {
  name: string;
  version: string;
  folder: string;
  platforms?: string[];
  whole: boolean;
};

const readPackage = (path: string) => PackageSchema.parse(JSON.parse(readFileSync(path, 'utf8')));

const packageDirectory = (root: string, file: string) => {
  const path = relative(root, file);
  const at = path.lastIndexOf('node_modules/');

  if (at < 0) return undefined;

  const rest = path.slice(at + 'node_modules/'.length).split('/');
  const name = rest.slice(0, rest[0]?.startsWith('@') ? 2 : 1).join('/');

  return `${path.slice(0, at)}node_modules/${name}`;
};

const resolveFrom = (specifier: string, directory: string) => {
  try {
    return realpathSync(Bun.resolveSync(specifier.replace(/\?.*$/, ''), directory));
  } catch {
    return undefined;
  }
};

export const reachedPackages = (root: string, entries: string[], stops: Set<string>) => {
  const directories = new Set<string>();
  const visited = new Set<string>();
  const queue = entries.map((entry) => join(root, entry));

  for (let file = queue.pop(); file; file = queue.pop()) {
    if (visited.has(file) || !existsSync(file)) continue;

    visited.add(file);

    const named = file.endsWith('.d.ts') ? [] : specifiers(file, readFileSync(file, 'utf8'));

    for (const specifier of named) {
      if (!specifier) continue;

      const target = resolveFrom(specifier, dirname(file));
      const directory = target && packageDirectory(root, target);

      if (!target || !target.startsWith(`${root}/`)) continue;

      if (directory && stops.has(packageOf(specifier) ?? '')) {
        directories.add(directory);
        continue;
      }

      if (directory) directories.add(directory);

      queue.push(target);
    }
  }

  return directories;
};

const matches = (allowed: string | string[] | undefined, value: string | undefined) => {
  if (allowed === undefined || value === undefined) return true;

  const list = [allowed].flat();

  if (list.includes(`!${value}`)) return false;

  return list.includes(value) || list.every((item) => item.startsWith('!'));
};

const buildsFor = (meta: LockMeta | undefined, platform: Platform) =>
  matches(meta?.os, platform.os) &&
  matches(meta?.cpu, platform.cpu) &&
  matches(meta?.libc, platform.libc);

type Build = { name: string; path?: string | undefined; meta?: LockMeta | undefined };

const installedLike = (builds: Build[], { name, meta }: Build, host: Platform) =>
  builds.find(
    (each) =>
      each.path &&
      buildsFor(each.meta, host) &&
      family(each.name, each.meta) === family(name, meta),
  )?.path;

const restricted = (meta: LockMeta | undefined) => Boolean(meta?.os || meta?.cpu);

// oxlint-disable-next-line visor/comments -- sharp's builds and libvips's are optional siblings
/**
 * What a platform build's name says before its platform. Builds that share it are one package, so one
 * for this machine tells the licence of those that aren't installed.
 */
const family = (name: string, meta: LockMeta | undefined) => {
  const [os] = [meta?.os ?? []].flat();
  const at = os ? name.indexOf(os) : -1;

  return at < 0 ? name : name.slice(0, at);
};

const label = ({ os, cpu }: Platform) => `${os}-${cpu}`;

const lockKeyFor = (root: string, directory: string) => {
  const workspace = /^((?:apps|packages)\/[^/]+)\/node_modules\//.exec(directory)?.[1];
  const inner = directory.replace(/^(?:(?:apps|packages)\/[^/]+\/)?node_modules\//, '');
  const key = inner.split('/node_modules/').join('/');

  if (!workspace) return key;

  const { name } = readPackage(join(root, workspace, 'package.json'));

  return `${String(name)}/${key}`;
};

export const createInstall = (root: string) => {
  const lock = LockSchema.parse(Bun.JSONC.parse(readFileSync(join(root, 'bun.lock'), 'utf8')));

  const host: Platform = { os: process.platform, cpu: process.arch };
  const lockKey = (directory: string) => lockKeyFor(root, directory);

  const entry = (directory: string) => lock.packages[lockKey(directory)];

  const installed = (directory: string): Shipped => {
    const data = readPackage(join(root, directory, 'package.json'));
    const version = String(data.version);
    const locked = entry(directory)?.id;

    // A package pinned to a Git commit locks as `name@github:owner/repo#commit`, without a version.
    if (locked && !locked.includes('@github:') && !locked.endsWith(`@${version}`)) {
      throw new Error(`${directory} is ${version} but bun.lock has ${locked}; run bun install.`);
    }

    return { name: String(data.name), version, folder: directory, whole: false };
  };

  const platformBuilds = (directory: string, platforms: Platform[]) => {
    const data = readPackage(join(root, directory, 'package.json'));

    const optional = Object.keys(data.optionalDependencies).map((name) => {
      const path = resolveFrom(`${name}/package.json`, join(root, directory));
      const nested = `${lockKey(directory)}/${name}`;
      const key = lock.packages[nested] ? nested : name;

      return { name, path, meta: lock.packages[key]?.meta, key };
    });

    const builds = optional.filter(({ meta }) => restricted(meta));

    return builds.flatMap((build): Shipped[] => {
      const { name, path, meta, key } = build;
      const targets = platforms.filter((platform) => buildsFor(meta, platform));

      if (!targets.length) return [];

      if (path && buildsFor(meta, host)) {
        return [{ ...installed(relative(root, dirname(path))), platforms: targets.map(label) }];
      }

      const sibling = installedLike(builds, build, host);

      if (!sibling) {
        throw new Error(`${name}, which ${directory} loads, has no installed build to read.`);
      }

      const id = lock.packages[key]?.id ?? '';

      return [
        {
          name,
          version: id.slice(id.lastIndexOf('@') + 1),
          folder: relative(root, dirname(sibling)),
          platforms: targets.map(label),
          whole: false,
        },
      ];
    });
  };

  const closure = (names: string[], from: string) => {
    const found = new Map<string, Shipped>();
    const queue = names.map((name) => ({ name, from, optional: false }));

    for (let next = queue.pop(); next; next = queue.pop()) {
      const path = resolveFrom(`${next.name}/package.json`, join(root, next.from));

      if (!path) {
        if (next.optional) continue;

        throw new Error(`${next.name} isn't installed.`);
      }

      // oxlint-disable-next-line visor/comments
      // A package whose exports name no package.json resolves to one of its directories' own, which
      // holds only a module type, so the package is where its name puts it.
      const directory = packageDirectory(root, path) ?? relative(root, dirname(path));

      if (found.has(directory)) continue;

      found.set(directory, { ...installed(directory), whole: true });

      const data = readPackage(join(root, directory, 'package.json'));
      const optionalPeers = Object.entries(data.peerDependenciesMeta);

      const skipped = new Set(
        optionalPeers.filter(([, meta]) => meta.optional).map(([name]) => name),
      );

      for (const name of Object.keys(data.dependencies)) {
        queue.push({ name, from: directory, optional: false });
      }

      for (const name of Object.keys(data.peerDependencies)) {
        if (!skipped.has(name)) queue.push({ name, from: directory, optional: false });
      }

      // Platform builds are added for every package by platformBuilds.
      for (const name of Object.keys(data.optionalDependencies)) {
        if (!restricted(lock.packages[name]?.meta)) {
          queue.push({ name, from: directory, optional: true });
        }
      }
    }

    return [...found.values()];
  };

  return { installed, platformBuilds, closure };
};
