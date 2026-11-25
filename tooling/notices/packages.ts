// Which npm packages a download carries: those its code reaches from its entries, by following
// every import as a bundler would, and the packages it copies whole with their dependencies.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { namedBeside } from '../import-graph';
import { packageOf } from '../package-boundaries';

/** A platform a download runs on, as package.json's `os`, `cpu` and `libc` name them. */
export type Platform = { os: string; cpu: string; libc?: string };

type LockEntry = [id: string, registry: string, meta?: LockMeta];

type LockMeta = {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalPeers?: string[];
  os?: string | string[];
  cpu?: string | string[];
  libc?: string | string[];
};

/** One copy of a package in a download: where it's installed, or the copy its licence is read from. */
export type Shipped = {
  name: string;
  version: string;
  /** Its folder from the repository root, or, for another platform's build, the installed sibling's. */
  folder: string;
  /** For another platform's build: the platforms it ships for, read from an installed sibling. */
  platforms?: string[];
  /** Copied whole into node_modules, rather than bundled into the download's code. */
  whole: boolean;
};

const CODE = /\.(?:[cm]?[jt]sx?)$/;
const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g;

const readJson = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

const record = (value: unknown): Record<string, string> =>
  value && typeof value === 'object' ? (value as Record<string, string>) : {};

/** The package folder a resolved file sits in, from the repository root, when it's in node_modules. */
const packageFolder = (root: string, file: string) => {
  const path = relative(root, file);
  const at = path.lastIndexOf('node_modules/');

  if (at < 0) return undefined;

  const rest = path.slice(at + 'node_modules/'.length).split('/');
  const name = rest.slice(0, rest[0]?.startsWith('@') ? 2 : 1).join('/');

  return `${path.slice(0, at)}node_modules/${name}`;
};

const specifiers = (file: string) => {
  const source = readFileSync(file, 'utf8');

  if (file.endsWith('.css')) return Array.from(source.matchAll(CSS_IMPORT), (match) => match[1]);

  if (!CODE.test(file) || file.endsWith('.d.ts')) return [];

  try {
    const loader = /x$/.test(file) ? 'tsx' : 'ts';

    return [
      ...new Bun.Transpiler({ loader }).scanImports(source).map(({ path }) => path),
      ...namedBeside(source),
    ];
  } catch {
    return [];
  }
};

const resolveFrom = (specifier: string, folder: string) => {
  try {
    return realpathSync(Bun.resolveSync(specifier.replace(/\?.*$/, ''), folder));
  } catch {
    return undefined;
  }
};

/**
 * The installed package folders the code reaches from `entries`, following imports through the
 * repository's own files and on into each package's, but not into the `stops`, which ship whole.
 */
export const reachedPackages = (root: string, entries: string[], stops: Set<string>) => {
  const folders = new Set<string>();
  const visited = new Set<string>();
  const queue = entries.map((entry) => join(root, entry));

  for (let file = queue.pop(); file; file = queue.pop()) {
    if (visited.has(file) || !existsSync(file)) continue;

    visited.add(file);

    for (const specifier of specifiers(file)) {
      if (!specifier) continue;

      const target = resolveFrom(specifier, dirname(file));
      const folder = target && packageFolder(root, target);

      if (!target || !target.startsWith(`${root}/`)) continue;

      if (folder && stops.has(packageOf(specifier) ?? '')) {
        folders.add(folder);
        continue;
      }

      if (folder) folders.add(folder);

      queue.push(target);
    }
  }

  return folders;
};

const matches = (allowed: string | string[] | undefined, value: string | undefined) => {
  if (allowed === undefined || value === undefined) return true;

  const list = [allowed].flat();

  if (list.includes(`!${value}`)) return false;

  return list.includes(value) || list.every((item) => item.startsWith('!'));
};

/** Whether a lockfile package builds for `platform`. */
const buildsFor = (meta: LockMeta | undefined, platform: Platform) =>
  matches(meta?.os, platform.os) &&
  matches(meta?.cpu, platform.cpu) &&
  matches(meta?.libc, platform.libc);

const restricted = (meta: LockMeta | undefined) => Boolean(meta?.os || meta?.cpu);

const label = ({ os, cpu }: Platform) => `${os}-${cpu}`;

/** The repository's lockfile and installed packages, which the walks above read through. */
export const createInstall = (root: string) => {
  const lock = Bun.JSONC.parse(readFileSync(join(root, 'bun.lock'), 'utf8')) as {
    packages: Record<string, LockEntry>;
  };

  const host: Platform = { os: process.platform, cpu: process.arch };

  /** The lockfile key of an installed folder: `a/node_modules/b` is `a/b`. */
  const lockKey = (folder: string) => {
    const workspace = /^((?:apps|packages)\/[^/]+)\/node_modules\//.exec(folder)?.[1];
    const inner = folder.replace(/^(?:(?:apps|packages)\/[^/]+\/)?node_modules\//, '');
    const key = inner.split('/node_modules/').join('/');

    if (!workspace) return key;

    const name = readJson(join(root, workspace, 'package.json')).name;

    return `${String(name)}/${key}`;
  };

  const entry = (folder: string) => lock.packages[lockKey(folder)];

  const installed = (folder: string): Shipped => {
    const data = readJson(join(root, folder, 'package.json'));
    const version = String(data.version);
    const locked = entry(folder)?.[0];

    // A package pinned to a Git commit locks as `name@github:owner/repo#commit`, without a version.
    if (locked && !locked.includes('@github:') && !locked.endsWith(`@${version}`))
      throw new Error(`${folder} is ${version} but bun.lock has ${locked}; run bun install.`);

    return { name: String(data.name), version, folder, whole: false };
  };

  /**
   * The platform builds `folder` loads: its optional dependencies that build only for some
   * platforms. The host's come from node_modules; another platform's are named by the lockfile,
   * and their licence is read from the host's build of the same release.
   */
  const platformBuilds = (folder: string, platforms: Platform[]) => {
    const data = readJson(join(root, folder, 'package.json'));

    const optional = Object.keys(record(data.optionalDependencies)).map((name) => {
      const path = resolveFrom(`${name}/package.json`, join(root, folder));
      const key = path ? lockKey(relative(root, dirname(path))) : name;

      return { name, path, meta: (lock.packages[key] ?? lock.packages[name])?.[2], key };
    });

    const builds = optional.filter(({ meta }) => restricted(meta));
    const sibling = builds.find(({ path }) => path)?.path;

    return builds.flatMap(({ name, path, meta, key }): Shipped[] => {
      const targets = platforms.filter((platform) => buildsFor(meta, platform));

      if (!targets.length) return [];

      if (path && buildsFor(meta, host))
        return [{ ...installed(relative(root, dirname(path))), platforms: targets.map(label) }];

      if (!sibling)
        throw new Error(`${name}, which ${folder} loads, has no installed build to read.`);

      const id = lock.packages[key]?.[0] ?? '';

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

  /** A package and what it needs at run time, as package-assets.ts copies them. */
  const closure = (names: string[], from: string) => {
    const found = new Map<string, Shipped>();
    const queue = names.map((name) => ({ name, from, optional: false }));

    for (let next = queue.pop(); next; next = queue.pop()) {
      const path = resolveFrom(`${next.name}/package.json`, join(root, next.from));

      if (!path) {
        if (next.optional) continue;

        throw new Error(`${next.name} isn't installed.`);
      }

      // A package whose exports name no package.json resolves to one of its folders' own, which
      // holds only a module type, so the package is where its name puts it.
      const folder = packageFolder(root, path) ?? relative(root, dirname(path));

      if (found.has(folder)) continue;

      found.set(folder, { ...installed(folder), whole: true });

      const data = readJson(join(root, folder, 'package.json'));
      const optionalPeers = Object.entries(record(data.peerDependenciesMeta));

      const skipped = new Set(
        optionalPeers.filter(([, meta]) => record(meta).optional).map(([name]) => name),
      );

      for (const name of Object.keys(record(data.dependencies)))
        queue.push({ name, from: folder, optional: false });

      for (const name of Object.keys(record(data.peerDependencies)))
        if (!skipped.has(name)) queue.push({ name, from: folder, optional: false });

      // Platform builds are added for every package by platformBuilds.
      for (const name of Object.keys(record(data.optionalDependencies)))
        if (!restricted(lock.packages[name]?.[2]))
          queue.push({ name, from: folder, optional: true });
    }

    return [...found.values()];
  };

  return { installed, platformBuilds, closure };
};
