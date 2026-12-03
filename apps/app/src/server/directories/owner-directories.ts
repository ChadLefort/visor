import { constants } from 'node:fs';
import { access, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { contains } from '@visor/shared/profile/paths.node';
import type { DirectorySuggestion } from '@visor/shared/projects/directories';
import { WorkflowControlError } from '@visor/shared/responses';

import { abbreviateHome, expandHome } from '~/server/files/paths';

const SYSTEM_DIRECTORIES = [
  '/System',
  '/Library',
  '/Applications',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/private',
  '/var',
  '/dev',
  '/tmp',
  '/opt',
  '/cores',
  '/proc',
  '/sys',
  '/boot',
  '/root',
  '/run',
  '/lib',
  '/lib32',
  '/lib64',
  '/snap',
];

export type DirectoryRules = { home: string; profile: string; within?: string | undefined };

const refused = (message: string) => new WorkflowControlError('invalid-request', message);

const outsideOf = (within: string) => `This Visor works only in directories inside ${within}.`;

// oxlint-disable-next-line visor/comments
// Real paths, so a link can't lead a chat into a directory the rules keep it out of. On macOS /etc
// is really /private/etc, so both spellings count.
const realRules = async ({ home, profile, within }: DirectoryRules) => ({
  home: await realpath(home).catch(() => resolve(home)),
  profile: await realpath(profile).catch(() => resolve(profile)),
  within: within && (await realpath(within).catch(() => resolve(within))),
  system: [
    ...SYSTEM_DIRECTORIES,
    ...(await Promise.all(
      SYSTEM_DIRECTORIES.map((directory) => realpath(directory).catch(() => directory)),
    )),
  ],
});

// oxlint-disable-next-line visor/comments
// Inside home, hidden directories and ~/Library hold settings and secrets; outside it, the system's
// directories are off limits. Home itself, and anything holding it or Visor's data, never is one.
const refusal = (directory: string, rules: Awaited<ReturnType<typeof realRules>>) => {
  if (contains(rules.profile, directory)) {
    return "That's Visor's own data directory, so nothing works there.";
  }

  if (rules.within && !contains(rules.within, directory)) return outsideOf(rules.within);

  if (contains(directory, rules.home) || contains(directory, rules.profile)) {
    return "Your home directory, or a directory that holds it or Visor's data, is too broad. Choose one inside it or elsewhere.";
  }

  if (contains(rules.home, directory)) {
    const [first = ''] = relative(rules.home, directory).split(sep);

    return first.startsWith('.') || first === 'Library'
      ? 'Hidden directories and ~/Library hold settings and secrets, so nothing works there.'
      : undefined;
  }

  return rules.system.some((root) => contains(root, directory))
    ? "Choose a directory of your own, not one of the system's."
    : undefined;
};

const expand = (path: string, home: string) => {
  const expanded = expandHome(path, home);

  if (!isAbsolute(expanded)) throw refused('Give the directory as a full path, like ~/homelab.');

  return expanded;
};

// oxlint-disable-next-line visor/comments
// Checked as written before anything on disk is looked at, so a path outside the one directory says
// nothing about whether it's there. Its real path is checked again after, for links leading out.
const requireWithin = async (path: string, { home, within }: DirectoryRules) => {
  if (!within) return;

  const written = resolve(expand(path, home));
  const real = await realpath(within).catch(() => resolve(within));

  if (!contains(within, written) && !contains(real, written)) throw refused(outsideOf(real));
};

export const realDirectory = async (path: string, rules: DirectoryRules) => {
  await requireWithin(path, rules);

  const directory = await realpath(expand(path, rules.home)).catch(() => {
    throw refused(`${path} doesn't exist.`);
  });

  if (!(await stat(directory)).isDirectory()) throw refused(`${path} isn't a directory.`);

  return directory;
};

export const directoryRefusals = async (rules: DirectoryRules) => {
  const real = await realRules(rules);

  return (directory: string) => refusal(directory, real);
};

// oxlint-disable-next-line visor/comments
/**
 * The real path of a directory the owner chose for a chat to work in, or why it can't be one. Only
 * the owner's own choice reaches this; agents and links never set a chat's directory.
 */
export const checkOwnerDirectory = async (path: string, rules: DirectoryRules) => {
  const directory = await realDirectory(path, rules);
  const reason = refusal(directory, await realRules(rules));

  if (reason) throw refused(reason);

  await access(directory, constants.R_OK | constants.X_OK).catch(() => {
    throw refused(`Visor can't read ${path}.`);
  });

  return directory;
};

// oxlint-disable-next-line visor/comments
/**
 * The real path of a directory Visor makes things in, like worktrees, by the same rules. It may not
 * exist yet, so the part that does is followed through any links.
 */
export const checkOwnerTarget = async (path: string, rules: DirectoryRules) => {
  await requireWithin(path, rules);

  const missing: string[] = [];
  let existing = resolve(expand(path, rules.home));
  let real = await realpath(existing).catch(() => undefined);

  // The root always exists, so this ends.
  while (real === undefined) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
    real = await realpath(existing).catch(() => undefined);
  }

  const directory = join(real, ...missing);

  if (!missing.length && !(await stat(directory)).isDirectory()) {
    throw refused(`${path} isn't a directory.`);
  }

  const reason = refusal(directory, await realRules(rules));

  if (reason) throw refused(reason);

  return directory;
};

const SUGGESTIONS = 20;

export const directoryLabel = async (directory: string, rules: DirectoryRules) =>
  abbreviateHome(directory, (await realRules(rules)).home);

// oxlint-disable-next-line visor/comments
/**
 * Directories under the owner's home matching what's typed: the ones inside a path ending in `/`, or
 * those beside it whose names start with its last part. Hidden and refused directories aren't offered.
 */
export const suggestDirectories = async (
  query: string,
  rules: DirectoryRules,
): Promise<DirectorySuggestion[]> => {
  const real = await realRules(rules);
  const typed = query.trim() || '~/';
  const expanded = typed.startsWith('~') ? join(real.home, typed.slice(1)) : typed;

  if (!isAbsolute(expanded)) return [];

  const parent = typed.endsWith('/') ? expanded : dirname(expanded);
  const prefix = typed.endsWith('/') ? '' : basename(expanded).toLowerCase();
  const directory = await realpath(parent).catch(() => undefined);

  if (!directory || !contains(real.home, directory)) return [];

  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);

  return entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        entry.name.toLowerCase().startsWith(prefix),
    )
    .map((entry) => join(directory, entry.name))
    .filter((path) => !refusal(path, real))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, SUGGESTIONS)
    .map((path) => ({ path, label: abbreviateHome(path, real.home) }));
};
