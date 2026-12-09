import { cp, lstat, mkdir, realpath, stat } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { allowedResourcePath } from './resources';
import { PACKAGE_NAME } from './stage-manifest';

const PackageSchema = z.object({
  name: z.string(),
  dependencies: z.optional(z.unknown()),
  optionalDependencies: z.optional(z.unknown()),
  peerDependencies: z.optional(z.unknown()),
  peerDependenciesMeta: z.catch(
    z.record(
      z.string(),
      z.catch(z.object({ optional: z.optional(z.unknown()) }), { optional: undefined }),
    ),
    {},
  ),
});

const DependenciesSchema = z.optional(z.union([JsonObjectSchema, z.array(z.unknown())]));

export const packageData = async (path: string) => {
  const value = parseOrThrow(
    PackageSchema,
    await Bun.file(join(path, 'package.json')).json(),
    () => new Error('Invalid dependency metadata.'),
  );

  const names = (key: 'dependencies' | 'optionalDependencies' | 'peerDependencies') =>
    Object.keys(
      parseOrThrow(DependenciesSchema, value[key], () => new Error('Invalid dependency map.')) ??
        {},
    );

  const peers = names('peerDependencies').filter(
    (name) => value.peerDependenciesMeta[name]?.optional !== true,
  );

  return {
    name: value.name,
    required: [...names('dependencies'), ...peers],
    optional: names('optionalDependencies'),
  };
};

export const resolvePackage = async (name: string, from: string, root: string) => {
  if (!PACKAGE_NAME.test(name)) throw new Error('Invalid package name.');

  let directory = from;

  while (directory.startsWith(root)) {
    const candidate = join(directory, 'node_modules', name);

    try {
      if ((await stat(join(candidate, 'package.json'))).isFile()) return await realpath(candidate);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }

    if (directory === root) break;

    directory = dirname(directory);
  }
};

type CopyContext = {
  root: string;
  destination: string;
  visited: Set<string>;
  copied: string[];
  bundled: Set<string>;
};

export const isRuntimeModule = (name: string) =>
  isBuiltin(name) || name === 'bun' || name.startsWith('bun:');

// The Code view's language server: tsc loads the lib declarations beside its binary.
const readsOwnFiles = (name: string) => name.startsWith('@typescript/typescript-');

const TEST_DIRECTORIES = new Set(['test', 'tests', '__tests__']);
export const DECLARATION = /\.d\.[cm]?ts$/;
const PACKAGE_DOC = /^(?:readme|changelog|history)(?:[.-].*)?\.(?:md|markdown)$/i;

const unused = (local: string) => {
  const parts = local.split(sep);
  const name = parts.at(-1) ?? '';

  return TEST_DIRECTORIES.has(parts[0] ?? '') || DECLARATION.test(name) || PACKAGE_DOC.test(name);
};

const productionFilter = (dependency: string, trim: boolean) => async (path: string) => {
  const local = relative(dependency, path);

  if (
    local &&
    (!allowedResourcePath(local) ||
      local.split(sep).includes('node_modules') ||
      local.endsWith('.map') ||
      (trim && unused(local)))
  ) {
    return false;
  }

  if ((await lstat(path)).isSymbolicLink()) {
    throw new Error('Production package contains a symlink.');
  }

  return true;
};

const copyPackage = async (dependency: string, target: string, trim: boolean) => {
  await mkdir(dirname(target), { recursive: true });
  await cp(dependency, target, {
    recursive: true,
    dereference: true,
    filter: productionFilter(dependency, trim),
  });
};

const visitDependencies = async (context: CopyContext, directory: string, entries?: string[]) => {
  const { root, visited, copied } = context;
  const data = entries ? { required: entries, optional: [] } : await packageData(directory);

  for (const [name, optional] of [
    ...data.required.map((name) => [name, false] as const),
    ...data.optional.map((name) => [name, true] as const),
  ]) {
    if (isRuntimeModule(name)) {
      continue;
    }

    const dependency = await resolvePackage(name, directory, root);

    if (!dependency) {
      if (optional) continue;

      throw new Error(`Missing production dependency: ${name}`);
    }

    const path = relative(root, dependency);

    if (!path.startsWith(`node_modules${sep}`) || !allowedResourcePath(path)) {
      throw new Error('Dependency escapes local installation.');
    }

    if (visited.has(dependency) || context.bundled.has(path.split(sep).join('/'))) continue;

    visited.add(dependency);
    await copyPackage(dependency, join(context.destination, path), !readsOwnFiles(name));
    copied.push(path.split(sep).join('/'));
    await visitDependencies(context, dependency);
  }
};

export const copyProductionDependencies = async (
  source: string,
  destination: string,
  entryPackages?: string[],
  bundled: string[] = [],
) => {
  const root = await realpath(source);
  const copied: string[] = [];

  await visitDependencies(
    {
      root,
      destination,
      visited: new Set<string>(),
      copied,
      bundled: new Set(bundled.map((name) => `node_modules/${name}`)),
    },
    root,
    entryPackages,
  );

  return copied.sort();
};
