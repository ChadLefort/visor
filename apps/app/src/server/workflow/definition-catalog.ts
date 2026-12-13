import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

import { DEFINITION_FILE_LIMIT } from '@visor/shared/agents/definition-files';
import { ObjectOrEmptySchema } from '@visor/shared/wire';
import { parseDocument } from 'yaml';

import type { StoredItem } from './documents';

const HEADER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export const readFrontmatter = (content: string) => {
  const header = content.match(HEADER);

  if (!header) return { kind: 'missing' } as const;

  const document = parseDocument(header[1]);

  if (document.errors.length) {
    return { kind: 'malformed', yaml: header[1] } as const;
  }

  return {
    kind: 'parsed',
    frontmatter: ObjectOrEmptySchema.parse(document.toJS()),
    body: content.slice(header[0].length).replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim(),
  } as const;
};

export const DEFINITION_COUNT_LIMIT = 100;

export type StampCache<T> = Map<string, { stamp: string; value: T }>;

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

    if (!stat.isFile() || stat.size > DEFINITION_FILE_LIMIT) {
      throw new Error(`${name}.md exceeds the regular-file limit.`);
    }

    const value = parse(await file.readFile('utf8'));

    cache.set(target, { stamp, value });

    return value;
  } finally {
    await file.close();
  }
};

export type DefinitionScope = { workspace?: string; sourceProject?: string };

export const definitionScope = (
  item: Pick<StoredItem, 'sourceRepo' | 'workspace'> | undefined,
  cwd: string | undefined,
): DefinitionScope =>
  item?.sourceRepo
    ? { workspace: cwd ?? item.workspace ?? item.sourceRepo, sourceProject: item.sourceRepo }
    : {};

type Level = 'global' | 'project';

export const latestByName = <D extends { name: string }>(definitions: Iterable<D>) =>
  new Map([...definitions].map((definition) => [definition.name, definition]));

export const loadDefinitions = async <F extends { scope: Level }, D extends { name: string }>(
  scope: DefinitionScope,
  directories: (project?: string) => F[],
  read: (directories: F[], level: Level) => Promise<D[]>,
) => {
  const readLevel = (level: Level, project?: string) =>
    read(
      directories(project).filter((directory) => directory.scope === level),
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
