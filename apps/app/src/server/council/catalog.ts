import { readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { CouncilDefinition } from '@visor/shared/agents/council';
import { DEFINITION_NAME } from '@visor/shared/agents/definition-name';
import { isMissing } from '@visor/shared/fs-errors';

import {
  DEFINITION_COUNT_LIMIT,
  loadDefinitions,
  readFrontmatter,
  readStampedFile,
} from '~/server/workflow/definition-catalog';
import type { DefinitionScope, StampCache } from '~/server/workflow/definition-catalog';

import { lineupOf } from './lineup';

const logger = getLogger(['visor', 'council']);

export type CouncilDirectories = { piPrompts: string; profileCouncils: string };

export type CouncilEntry = CouncilDefinition & { body: string };

export type CouncilDirectory = Pick<CouncilDefinition, 'source' | 'scope'> & { path: string };

export const councilDirectories = (
  global: CouncilDirectories,
  project?: string,
): CouncilDirectory[] => [
  { source: 'pi', scope: 'global', path: global.piPrompts },
  { source: 'visor', scope: 'global', path: global.profileCouncils },
  ...(project
    ? ([
        { source: 'pi', scope: 'project', path: join(project, '.pi', 'prompts') },
        { source: 'visor', scope: 'project', path: join(project, '.visor', 'councils') },
      ] as const)
    : []),
];

type ParsedPrompt =
  | { kind: 'other' }
  | { kind: 'council'; fields: Record<string, unknown>; body: string }
  | { kind: 'problem'; problem: string };

export const parsePrompt = (content: string): ParsedPrompt => {
  const read = readFrontmatter(content);

  if (read.kind === 'missing') return { kind: 'other' };

  // Front matter that doesn't parse is a council's only when it says so.
  if (read.kind === 'malformed') {
    return /^bestOfN\s*:/m.test(read.yaml)
      ? { kind: 'problem', problem: "Its front matter isn't valid YAML." }
      : { kind: 'other' };
  }

  if (!Object.hasOwn(read.frontmatter, 'bestOfN')) return { kind: 'other' };

  return { kind: 'council', fields: read.frontmatter, body: read.body };
};

const parsedPrompts: StampCache<ParsedPrompt> = new Map();

const MAX_DEPTH = 4;

const ENTRY_LIMIT = 2000;

type Walk = { entries: number; cut: boolean };

type Found = { real: string; file: string };

async function* markdownFiles(
  directory: string,
  walk: Walk,
  prefix = '',
  depth = 0,
): AsyncGenerator<Found> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);

  for (const entry of entries.sort((first, second) => first.name.localeCompare(second.name))) {
    if (++walk.entries > ENTRY_LIMIT) {
      walk.cut = true;

      return;
    }

    const real = await realpath(join(directory, entry.name)).catch(() => undefined);

    if (!real) continue;

    if (entry.name.endsWith('.md')) yield { real, file: prefix + entry.name.slice(0, -3) };
    else if (depth < MAX_DEPTH && (entry.isDirectory() || entry.isSymbolicLink())) {
      yield* markdownFiles(real, walk, `${prefix}${entry.name}/`, depth + 1);
    }
  }
}

const directoryRoot = async (path: string) => {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error)) {
      logger.warning('A council directory could not be read: {error}', { error });
    }

    return undefined;
  }
};

// oxlint-disable-next-line visor/comments
// Says in the list that a directory had more than its walk read, so councils past it aren't missed
// in silence.
const limitEntry = (directory: CouncilDirectory, root: string): CouncilEntry => ({
  name: `more-in-${directory.source}-${directory.scope}`,
  source: directory.source,
  scope: directory.scope,
  path: root,
  problem: `Visor reads up to ${DEFINITION_COUNT_LIMIT} councils and ${ENTRY_LIMIT} files in ${root}, so councils past them are left out.`,
  body: '',
});

export const councilOf = (
  name: string,
  parsed: Exclude<ParsedPrompt, { kind: 'other' }>,
  reviewer: string | undefined,
): Pick<CouncilEntry, 'description' | 'lineup' | 'problem' | 'body'> => {
  if (parsed.kind === 'problem') return { problem: parsed.problem, body: '' };

  const { description } = parsed.fields;
  const described = typeof description === 'string' && description.trim() ? { description } : {};

  if (!DEFINITION_NAME.test(name)) {
    return {
      ...described,
      problem: 'Name its file with letters, digits, dots, dashes or underscores.',
      body: '',
    };
  }

  try {
    return { ...described, lineup: lineupOf(parsed.fields.bestOfN, reviewer), body: parsed.body };
  } catch (error) {
    return {
      ...described,
      problem: error instanceof Error ? error.message : String(error),
      body: '',
    };
  }
};

// oxlint-disable-next-line visor/comments
// Named by its file's own name in the directory, a link's rather than what it leads to, as a
// subagent is.
const definitionOf = (
  directory: CouncilDirectory,
  { real: path, file, parsed }: FoundCouncil,
  reviewer: string | undefined,
): CouncilEntry => {
  const name = basename(file);

  return {
    name,
    source: directory.source,
    scope: directory.scope,
    path,
    ...councilOf(name, parsed, reviewer),
  };
};

const readPrompt = (path: string) =>
  readStampedFile(parsedPrompts, basename(path, '.md'), path, parsePrompt).catch(
    (error: unknown) => {
      logger.warning('A prompt could not be read as a council: {error}', { error });

      return { kind: 'other' } as const;
    },
  );

export type FoundCouncil = Found & { parsed: Exclude<ParsedPrompt, { kind: 'other' }> };

export const findCouncils = async (directory: CouncilDirectory) => {
  const root = await directoryRoot(directory.path);
  const councils: FoundCouncil[] = [];
  const walk: Walk = { entries: 0, cut: false };

  if (!root) return { councils };

  for await (const found of markdownFiles(root, walk)) {
    const parsed = await readPrompt(found.real);

    if (parsed.kind === 'other') continue;

    if (councils.length === DEFINITION_COUNT_LIMIT) {
      walk.cut = true;
      break;
    }

    councils.push({ ...found, parsed });
  }

  return { councils, ...(walk.cut ? { limit: limitEntry(directory, root) } : {}) };
};

const readDirectory = async (directory: CouncilDirectory, reviewer: string | undefined) => {
  const { councils, limit } = await findCouncils(directory);
  const entries = councils.map((found) => definitionOf(directory, found, reviewer));

  return limit ? [...entries, limit] : entries;
};

const readDirectories = async (
  directories: readonly CouncilDirectory[],
  reviewer: string | undefined,
) => (await Promise.all(directories.map((directory) => readDirectory(directory, reviewer)))).flat();

// oxlint-disable-next-line visor/comments
/**
 * The councils a conversation can start: Pi's prompts with a `bestOfN` block and Visor's own, global
 * then the project's, a later directory's council replacing an earlier one's of the same name. A file
 * with a mistake is listed with its problem and never hides the rest. The project's come from its
 * worktree, or from its source checkout when the worktree has none, as subagents do. `agents` are
 * the enabled subagents, for a reviewer that names none to be the one named Reviewer.
 */
export const loadCouncilCatalog = async (
  directories: CouncilDirectories,
  scope: DefinitionScope,
  agents: readonly string[],
) => {
  const reviewer = agents.find((name) => name.toLowerCase() === 'reviewer');

  return loadDefinitions(
    scope,
    (project) => councilDirectories(directories, project),
    (each) => readDirectories(each, reviewer),
  );
};

export const publicDefinition = ({ body: _body, ...definition }: CouncilEntry): CouncilDefinition =>
  definition;
