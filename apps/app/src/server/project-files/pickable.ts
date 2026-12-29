import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { MOST_PROJECT_FILES, ProjectFilePathSchema } from '@visor/shared/projects/project-files';
import type { ProjectFileList } from '@visor/shared/projects/project-files';
import { RequestError } from '@visor/shared/responses';

import { ignoredPaths, refuseIgnored } from '~/server/code/files/code-access';

import { isCopyable } from './checkout';

const MOST_ENTRIES = 20_000;

const LEFT_OUT_DIRECTORIES = new Set([
  '.angular',
  '.astro',
  '.build',
  '.cache',
  '.cxx',
  '.dart_tool',
  '.devenv',
  '.direnv',
  '.eggs',
  '.expo',
  '.git',
  '.gradle',
  '.hypothesis',
  '.ipynb_checkpoints',
  '.kotlin',
  '.mypy_cache',
  '.netlify',
  '.next',
  '.nox',
  '.nuxt',
  '.nx',
  '.nyc_output',
  '.output',
  '.parcel-cache',
  '.pnpm-store',
  '.pytest_cache',
  '.ruff_cache',
  '.sass-cache',
  '.serverless',
  '.svelte-kit',
  '.terraform',
  '.tox',
  '.turbo',
  '.venv',
  '.vite',
  '.worktrees',
  '.wrangler',
  '.yarn',
  '__pycache__',
  'bin',
  'bower_components',
  'build',
  'cache',
  'coverage',
  'deriveddata',
  'dist',
  'jspm_packages',
  'logs',
  'node_modules',
  'obj',
  'out',
  'playwright-report',
  'pods',
  'target',
  'temp',
  'test-results',
  'tmp',
  'vendor',
  'venv',
]);

const LEFT_OUT_FILE =
  /^(?:\.ds_store|thumbs\.db|desktop\.ini|next-env\.d\.ts|\..*cache|npm-debug\.log.*)$|\.(?:log|pid|sock|swp|swo|tmp|tsbuildinfo|py[cod]|class|o|obj|so|dylib|dll|a|map|lcov)$|~$/i;

const isLeftOut = (path: string) => {
  const names = path.toLowerCase().split('/');

  return (
    names.slice(0, -1).some((name) => LEFT_OUT_DIRECTORIES.has(name)) ||
    LEFT_OUT_FILE.test(names.at(-1) ?? '')
  );
};

const HOLDS_A_REPOSITORY_OR_CACHE = new Set(['.git', 'cachedir.tag', 'pyvenv.cfg']);

const entriesOf = (directory: string) =>
  readdir(directory, { withFileTypes: true }).catch((): Dirent[] => []);

const filesUnder = async (project: string, start: readonly string[]) => {
  const waiting = [...start];
  const found: string[] = [];
  let looked = 0;

  while (waiting.length && looked < MOST_ENTRIES) {
    const path = waiting.pop() ?? '';

    if (isLeftOut(path)) continue;

    if (!path.endsWith('/')) {
      found.push(path);
      continue;
    }

    const entries = await entriesOf(join(project, path));

    looked += entries.length;

    if (entries.some(({ name }) => HOLDS_A_REPOSITORY_OR_CACHE.has(name.toLowerCase()))) continue;

    for (const entry of entries) {
      if (entry.isDirectory()) waiting.push(`${path}${entry.name}/`);
      else if (entry.isFile() || entry.isSymbolicLink()) waiting.push(`${path}${entry.name}`);
    }
  }

  return { found, more: waiting.length > 0 };
};

const PRODUCTION = /^(?:pre)?prod(?:uction)?\d*$|^prd\d*$|^live\d*$/;

const wordsOf = (path: string) =>
  path
    .replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/);

const namesProduction = (path: string) => wordsOf(path).some((word) => PRODUCTION.test(word));

const canBeGiven = async (project: string, path: string) =>
  ProjectFilePathSchema.safeParse(path).success && (await isCopyable(project, path));

export const pickableFiles = async (
  project: string,
  picked: readonly string[] | undefined,
): Promise<ProjectFileList> => {
  const { found, more } = await filesUnder(project, [...(await ignoredPaths(project))]);
  const paths = new Set(picked);

  for (const path of found.toSorted()) {
    if (paths.size === MOST_PROJECT_FILES) break;

    if (!paths.has(path) && (await canBeGiven(project, path))) paths.add(path);
  }

  return {
    files: [...paths]
      .toSorted((a, b) => a.localeCompare(b))
      .map((path) => {
        const production = namesProduction(path);

        return {
          path,
          picked: picked ? picked.includes(path) : !production,
          ...(production ? { production } : {}),
        };
      }),
    ...(more || paths.size === MOST_PROJECT_FILES ? { more: true } : {}),
  };
};

export const requirePickable = async (
  project: string,
  paths: readonly string[],
  before: readonly string[] = [],
) => {
  const added = paths.filter((path) => !before.includes(path));
  const ignored = new Set(await refuseIgnored(project, added));
  const other = added.find((path) => !ignored.has(path));

  if (other) {
    throw new RequestError(
      'invalid-request',
      `Git doesn’t ignore ${other}, so a VM gets it from the branch.`,
    );
  }
};
