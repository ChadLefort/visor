import { lstat, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { API } from 'typescript/async';

import { checkoutFiles, git, stagedFiles } from '../repo';
import { addRuleSpacing } from './css-spacing';
import { addStatementSpacing } from './typescript-spacing';

const isStylesheet = (name: string) => name.endsWith('.css');

const isSource = (name: string) =>
  isStylesheet(name) || (/\.tsx?$/.test(name) && !/\.gen\.tsx?$/.test(name));

const spaceText = (api: API, text: string, fileName: string) =>
  isStylesheet(fileName) ? addRuleSpacing(text) : addStatementSpacing(api, text, fileName);

const gitOutput = (root: string, args: string[]) => {
  const output = git(root, args);

  if (output === undefined) throw new Error(`git ${args.join(' ')} failed`);

  return output;
};

const collectSpacingFiles = async (root: string) => {
  const files = checkoutFiles(root)
    .filter(isSource)
    .map((file) => join(root, file));

  // oxlint-disable-next-line visor/comments -- git ls-files lists symlinks too
  // Leaves out symlinks, which the checkout's list names too.
  const regular = await Promise.all(files.map(async (file) => (await lstat(file)).isFile()));

  return files.filter((_, index) => regular[index]).sort();
};

const spaceFile = async (api: API, file: string, mode: '--check' | '--write') => {
  const before = await readFile(file, 'utf8');
  const after = await spaceText(api, before, file);

  if (before === after) return false;

  if ((await spaceText(api, after, file)) !== after) {
    throw new Error(`Statement spacing is not idempotent in ${file}`);
  }

  if (mode === '--write') {
    if ((await readFile(file, 'utf8')) !== before) {
      throw new Error(`File changed during statement spacing: ${file}`);
    }

    await writeFile(file, after);
  }

  return true;
};

export const runStatementSpacing = async (
  root: string,
  mode: '--check' | '--write',
  excluded: string[] = [],
) => {
  const files = (await collectSpacingFiles(root)).filter(
    (file) => !excluded.includes(relative(root, file)),
  );

  await using api = new API({ cwd: root });
  // The parser runs in its own process, so files are spaced together rather than one at a time.
  const spaced = await Promise.all(files.map((file) => spaceFile(api, file, mode)));

  return files.filter((_, index) => spaced[index]).map((file) => relative(root, file));
};

/**
 * Spaces only what's about to be committed, like `bun fmt --staged`: each staged file in scope is
 * fixed and staged again. One that also has unstaged changes is checked as staged and not written,
 * since staging it again would commit the rest.
 */
export const runStagedSpacing = async (root: string, excluded: string[] = []) => {
  const inScope = new Set((await collectSpacingFiles(root)).map((file) => relative(root, file)));
  const fixed: string[] = [];
  const blocked: string[] = [];

  const { whole, partial } = stagedFiles(
    root,
    (path) => inScope.has(path) && !excluded.includes(path),
  );

  await using api = new API({ cwd: root });

  for (const path of whole) {
    const before = await readFile(join(root, path), 'utf8');
    const after = await spaceText(api, before, join(root, path));

    if (before === after) continue;

    await writeFile(join(root, path), after);
    fixed.push(path);
  }

  for (const path of partial) {
    const before = gitOutput(root, ['show', `:${path}`]);

    if ((await spaceText(api, before, join(root, path))) !== before) blocked.push(path);
  }

  if (fixed.length > 0) gitOutput(root, ['add', '--', ...fixed]);

  return { fixed, blocked };
};
