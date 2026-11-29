import { constants } from 'node:fs';
import { access, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { FolderSuggestion } from '@visor/shared/folders';
import { contains } from '@visor/shared/paths.node';
import { WorkflowControlError } from '@visor/shared/responses';

import { abbreviateHome, expandHome } from '~/server/files/paths';

/** The machine's own folders, which no chat or project works in, on macOS and Linux. */
const SYSTEM_FOLDERS = [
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

/**
 * What a chosen folder is checked against: the owner's home and Visor's profile, and the one folder
 * all choices must be inside, when there is one.
 */
export type FolderRules = { home: string; profile: string; within?: string | undefined };

const refused = (message: string) => new WorkflowControlError('invalid-request', message);

const outsideOf = (within: string) => `This Visor works only in folders inside ${within}.`;

// Real paths, so a link can't lead a chat into a folder the rules keep it out of. On macOS /etc
// is really /private/etc, so both spellings count.
const realRules = async ({ home, profile, within }: FolderRules) => ({
  home: await realpath(home).catch(() => resolve(home)),
  profile: await realpath(profile).catch(() => resolve(profile)),
  within: within && (await realpath(within).catch(() => resolve(within))),
  system: [
    ...SYSTEM_FOLDERS,
    ...(await Promise.all(SYSTEM_FOLDERS.map((folder) => realpath(folder).catch(() => folder)))),
  ],
});

// Inside home, hidden folders and ~/Library hold settings and secrets; outside it, the system's
// folders are off limits. Home itself, and anything holding it or Visor's data, never is one.
const refusal = (folder: string, rules: Awaited<ReturnType<typeof realRules>>) => {
  if (contains(rules.profile, folder))
    return "That's Visor's own data folder, so nothing works there.";

  if (rules.within && !contains(rules.within, folder)) return outsideOf(rules.within);

  if (contains(folder, rules.home) || contains(folder, rules.profile))
    return "Your home folder, or a folder that holds it or Visor's data, is too broad. Choose one inside it or elsewhere.";

  if (contains(rules.home, folder)) {
    const [first = ''] = relative(rules.home, folder).split(sep);

    return first.startsWith('.') || first === 'Library'
      ? 'Hidden folders and ~/Library hold settings and secrets, so nothing works there.'
      : undefined;
  }

  return rules.system.some((root) => contains(root, folder))
    ? "Choose a folder of your own, not one of the system's."
    : undefined;
};

const expand = (path: string, home: string) => {
  const expanded = expandHome(path, home);

  if (!isAbsolute(expanded)) throw refused('Give the folder as a full path, like ~/homelab.');

  return expanded;
};

// Checked as written before anything on disk is looked at, so a path outside the one folder says
// nothing about whether it's there. Its real path is checked again after, for links leading out.
const requireWithin = async (path: string, { home, within }: FolderRules) => {
  if (!within) return;

  const written = resolve(expand(path, home));
  const real = await realpath(within).catch(() => resolve(within));

  if (!contains(within, written) && !contains(real, written)) throw refused(outsideOf(real));
};

/** The real path of an existing folder, typed with `~` for home or as a full path. */
export const realFolder = async (path: string, rules: FolderRules) => {
  await requireWithin(path, rules);

  const folder = await realpath(expand(path, rules.home)).catch(() => {
    throw refused(`${path} doesn't exist.`);
  });

  if (!(await stat(folder)).isDirectory()) throw refused(`${path} isn't a folder.`);

  return folder;
};

/** Reads the rules once, for checking many real paths against them, as a folder scan's results. */
export const folderRefusals = async (rules: FolderRules) => {
  const real = await realRules(rules);

  return (folder: string) => refusal(folder, real);
};

/**
 * The real path of a folder the owner chose for a chat to work in, or why it can't be one. Only
 * the owner's own choice reaches this; agents and links never set a chat's folder.
 */
export const checkOwnerFolder = async (path: string, rules: FolderRules) => {
  const folder = await realFolder(path, rules);
  const reason = refusal(folder, await realRules(rules));

  if (reason) throw refused(reason);

  await access(folder, constants.R_OK | constants.X_OK).catch(() => {
    throw refused(`Visor can't read ${path}.`);
  });

  return folder;
};

/**
 * The real path of a folder Visor makes things in, like worktrees, by the same rules. It may not
 * exist yet, so the part that does is followed through any links.
 */
export const checkOwnerTarget = async (path: string, rules: FolderRules) => {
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

  const folder = join(real, ...missing);

  if (!missing.length && !(await stat(folder)).isDirectory())
    throw refused(`${path} isn't a folder.`);

  const reason = refusal(folder, await realRules(rules));

  if (reason) throw refused(reason);

  return folder;
};

const SUGGESTIONS = 20;

/** A folder as the owner reads it: under home it starts with `~/`, as suggestions do. */
export const folderLabel = async (folder: string, rules: FolderRules) =>
  abbreviateHome(folder, (await realRules(rules)).home);

/**
 * Folders under the owner's home matching what's typed: the ones inside a path ending in `/`, or
 * those beside it whose names start with its last part. Hidden and refused folders aren't offered.
 */
export const suggestFolders = async (
  query: string,
  rules: FolderRules,
): Promise<FolderSuggestion[]> => {
  const real = await realRules(rules);
  const typed = query.trim() || '~/';
  const expanded = typed.startsWith('~') ? join(real.home, typed.slice(1)) : typed;

  if (!isAbsolute(expanded)) return [];

  const parent = typed.endsWith('/') ? expanded : dirname(expanded);
  const prefix = typed.endsWith('/') ? '' : basename(expanded).toLowerCase();
  const folder = await realpath(parent).catch(() => undefined);

  if (!folder || !contains(real.home, folder)) return [];

  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);

  return entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        entry.name.toLowerCase().startsWith(prefix),
    )
    .map((entry) => join(folder, entry.name))
    .filter((path) => !refusal(path, real))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, SUGGESTIONS)
    .map((path) => ({ path, label: abbreviateHome(path, real.home) }));
};
