// What subagents and councils share in reading their definition files: which project they come
// from, the order their folders win in, and reading a file again only once it changes.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

import { parseFrontmatter } from '@earendil-works/pi-coding-agent';
import { DEFINITION_FILE_LIMIT } from '@visor/shared/definition-files';
import { parseDocument } from 'yaml';

import type { StoredItem } from './documents';

const HEADER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * A Markdown definition's YAML header and body: `missing` without a header, `malformed` when its
 * YAML doesn't parse. Councils read Pi's prompts the same way subagents read their files.
 */
export const readFrontmatter = (content: string) => {
  const header = content.match(HEADER);

  if (!header) return { kind: 'missing' } as const;

  if (parseDocument(header[1]).errors.length)
    return { kind: 'malformed', yaml: header[1] } as const;

  return { kind: 'parsed', ...parseFrontmatter(content) } as const;
};

/** The most definitions one folder has. */
export const DEFINITION_COUNT_LIMIT = 100;

/** Parsed files by path, each with the stamp of the file it was parsed from. */
export type StampCache<T> = Map<string, { stamp: string; value: T }>;

/**
 * Reads and parses a regular Markdown file, again only once it changes: the picker, @ messages and
 * every delegation list the definitions.
 */
export const readStampedFile = async <T>(
  cache: StampCache<T>,
  name: string,
  target: string,
  parse: (content: string) => T,
) => {
  const known = cache.get(target);
  const current = await lstat(target);
  const stamp = `${name}:${current.ino}:${current.size}:${current.mtimeMs}:${current.ctimeMs}`;

  if (known?.stamp === stamp) return known.value;

  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

  try {
    const stat = await file.stat();

    if (!stat.isFile() || stat.size > DEFINITION_FILE_LIMIT)
      throw new Error(`${name}.md exceeds the regular-file limit.`);

    const value = parse(await file.readFile('utf8'));

    cache.set(target, { stamp, value });

    return value;
  } finally {
    await file.close();
  }
};

/** Where a conversation's project definitions come from: its worktree, else its source checkout. */
export type DefinitionScope = { workspace?: string; sourceProject?: string };

/**
 * A conversation in a project reads that project's definitions from its worktree once it has one,
 * else from its source checkout.
 */
export const definitionScope = (
  item: Pick<StoredItem, 'sourceRepo' | 'workspace'> | undefined,
  cwd: string | undefined,
): DefinitionScope =>
  item?.sourceRepo
    ? { workspace: cwd ?? item.workspace ?? item.sourceRepo, sourceProject: item.sourceRepo }
    : {};

type Level = 'global' | 'project';

/**
 * The definition each name resolves to, given lowest first: a later one replaces an earlier one of
 * the same name.
 */
export const latestByName = <D extends { name: string }>(definitions: Iterable<D>) =>
  new Map([...definitions].map((definition) => [definition.name, definition]));

/**
 * A kind's definitions: its global folders', then those of the first project root that has any, a
 * later folder's definition replacing an earlier one's of the same name, sorted by name. `folders`
 * gives a kind's folders lowest first, and `read` reads some of them in that order.
 */
export const loadDefinitions = async <F extends { scope: Level }, D extends { name: string }>(
  scope: DefinitionScope,
  folders: (project?: string) => F[],
  read: (folders: F[], level: Level) => Promise<D[]>,
) => {
  const readLevel = (level: Level, project?: string) =>
    read(
      folders(project).filter((folder) => folder.scope === level),
      level,
    );

  const global = await readLevel('global');
  let local: D[] = [];

  for (const project of new Set(
    [scope.workspace, scope.sourceProject].filter((item): item is string => Boolean(item)),
  )) {
    local = await readLevel('project', project);

    if (local.length) break;
  }

  return [...latestByName([...global, ...local]).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
};
