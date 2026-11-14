import { cp, lstat, mkdir, readdir, realpath, stat, symlink } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { allowedResourcePath } from './resources';
import { PACKAGE_NAME, workspacePackages } from './stage-manifest';

const packageData = async (path: string) => {
  const value: unknown = await Bun.file(join(path, 'package.json')).json();

  if (!value || typeof value !== 'object' || !('name' in value) || typeof value.name !== 'string')
    throw new Error('Invalid dependency metadata.');

  const fields: Record<string, unknown> = Object.fromEntries(Object.entries(value));

  const names = (key: 'dependencies' | 'optionalDependencies' | 'peerDependencies') => {
    if (!(key in fields)) return [];

    const entries = fields[key];

    if (!entries || typeof entries !== 'object') throw new Error('Invalid dependency map.');

    return Object.keys(entries);
  };

  const peerMeta =
    'peerDependenciesMeta' in value &&
    value.peerDependenciesMeta &&
    typeof value.peerDependenciesMeta === 'object'
      ? Object.fromEntries(Object.entries(value.peerDependenciesMeta))
      : {};

  const peers = names('peerDependencies').filter((name) => {
    const metadata: unknown = peerMeta[name];

    return (
      !metadata ||
      typeof metadata !== 'object' ||
      !('optional' in metadata) ||
      metadata.optional !== true
    );
  });

  return {
    name: value.name,
    required: [...names('dependencies'), ...peers],
    optional: names('optionalDependencies'),
  };
};

const resolvePackage = async (name: string, from: string, root: string) => {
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
};

const isRuntimeModule = (name: string) =>
  isBuiltin(name) || name === 'bun' || name.startsWith('bun:');

const productionFilter = (dependency: string) => async (path: string) => {
  const local = relative(dependency, path);

  if (
    local &&
    (!allowedResourcePath(local) ||
      local.split(sep).includes('node_modules') ||
      local.endsWith('.map'))
  )
    return false;

  if ((await lstat(path)).isSymbolicLink())
    throw new Error('Production package contains a symlink.');

  return true;
};

const copyPackage = async (dependency: string, target: string) => {
  await mkdir(dirname(target), { recursive: true });
  await cp(dependency, target, {
    recursive: true,
    dereference: true,
    filter: productionFilter(dependency),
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

    if (!path.startsWith(`node_modules${sep}`) || !allowedResourcePath(path))
      throw new Error('Dependency escapes local installation.');

    if (visited.has(dependency)) continue;

    visited.add(dependency);
    await copyPackage(dependency, join(context.destination, path));
    copied.push(path.split(sep).join('/'));
    await visitDependencies(context, dependency);
  }
};

export const linkDependencies = async (source: string, project: string) => {
  const installed = join(source, 'node_modules');
  const linked = join(project, 'node_modules');
  const workspaces = await workspacePackages(project);

  await mkdir(linked, { recursive: true });

  for (const name of await readdir(installed)) {
    if (name.startsWith('@')) {
      await mkdir(join(linked, name));

      await Promise.all(
        (await readdir(join(installed, name)))
          .filter((child) => !workspaces.has(`${name}/${child}`))
          .map((child) => symlink(join(installed, name, child), join(linked, name, child))),
      );
    } else if (!workspaces.has(name)) {
      await symlink(join(installed, name), join(linked, name));
    }
  }

  for (const [name, directory] of workspaces) {
    await mkdir(dirname(join(linked, name)), { recursive: true });
    await symlink(join(project, directory), join(linked, name));
  }
};

export const copyProductionDependencies = async (
  source: string,
  destination: string,
  entryPackages?: string[],
) => {
  const root = await realpath(source);
  const copied: string[] = [];

  await visitDependencies(
    { root, destination, visited: new Set<string>(), copied },
    root,
    entryPackages,
  );

  return copied.sort();
};
