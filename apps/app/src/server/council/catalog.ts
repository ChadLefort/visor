import { readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { CouncilDefinition } from '@visor/shared/council';
import { DEFINITION_NAME } from '@visor/shared/definition-name';
import { isMissing } from '@visor/shared/fs-errors';

import {
  DEFINITION_COUNT_LIMIT,
  readFrontmatter,
  readStampedFile,
  type StampCache,
} from '@/server/workflow/subagents/agent-catalog';

import { lineupOf } from './lineup';

const logger = getLogger(['visor', 'council']);

/** The owner's global folders: Pi's prompts and `councils` in Visor's profile. */
export type CouncilFolders = { piPrompts: string; profileCouncils: string };

/** A council as the server keeps it: its definition and the shared task its file's body gives. */
export type CouncilEntry = CouncilDefinition & { body: string };

/** A folder councils come from: Visor's `councils` or Pi's `prompts`, global or a project's. */
export type CouncilFolder = Pick<CouncilDefinition, 'source' | 'scope'> & { path: string };

/** The folders councils come from, lowest first: a later one's council replaces an earlier one's. */
export const councilFolders = (global: CouncilFolders, project?: string): CouncilFolder[] => [
  { source: 'pi', scope: 'global', path: global.piPrompts },
  { source: 'visor', scope: 'global', path: global.profileCouncils },
  ...(project
    ? ([
        { source: 'pi', scope: 'project', path: join(project, '.pi', 'prompts') },
        { source: 'visor', scope: 'project', path: join(project, '.visor', 'councils') },
      ] as const)
    : []),
];

// A prompt's front matter: not a council without a `bestOfN` key, else its block, or what's wrong.
type ParsedPrompt =
  | { kind: 'other' }
  | { kind: 'council'; fields: Record<string, unknown>; body: string }
  | { kind: 'problem'; problem: string };

export const parsePrompt = (content: string): ParsedPrompt => {
  const read = readFrontmatter(content);

  if (read.kind === 'missing') return { kind: 'other' };

  // Front matter that doesn't parse is a council's only when it says so.
  if (read.kind === 'malformed')
    return /^bestOfN\s*:/m.test(read.yaml)
      ? { kind: 'problem', problem: "Its front matter isn't valid YAML." }
      : { kind: 'other' };

  if (!Object.hasOwn(read.frontmatter, 'bestOfN')) return { kind: 'other' };

  return { kind: 'council', fields: read.frontmatter, body: read.body };
};

const parsedPrompts: StampCache<ParsedPrompt> = new Map();

const MAX_DEPTH = 4;

/** The most files and folders one council folder's walk looks at, prompts and all. */
const ENTRY_LIMIT = 2000;

type Walk = { entries: number; cut: boolean };

/** A Markdown file the walk found: what it leads to, and where it is in the folder without `.md`. */
type Found = { real: string; file: string };

// Every Markdown file under a folder, by name, through links, a few folders deep at most, until
// the walk has looked at as many entries as it may.
async function* markdownFiles(
  folder: string,
  walk: Walk,
  prefix = '',
  depth = 0,
): AsyncGenerator<Found> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);

  for (const entry of entries.sort((first, second) => first.name.localeCompare(second.name))) {
    if (++walk.entries > ENTRY_LIMIT) {
      walk.cut = true;

      return;
    }

    const real = await realpath(join(folder, entry.name)).catch(() => undefined);

    if (!real) continue;

    if (entry.name.endsWith('.md')) yield { real, file: prefix + entry.name.slice(0, -3) };
    else if (depth < MAX_DEPTH && (entry.isDirectory() || entry.isSymbolicLink()))
      yield* markdownFiles(real, walk, `${prefix}${entry.name}/`, depth + 1);
  }
}

// The folder itself, through a link, or nothing when it isn't there.
const folderRoot = async (path: string) => {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isMissing(error)) logger.warning('A council folder could not be read: {error}', { error });

    return undefined;
  }
};

// Says in the list that a folder had more than its walk read, so councils past it aren't missed
// in silence.
const limitEntry = (folder: CouncilFolder, root: string): CouncilEntry => ({
  name: `more-in-${folder.source}-${folder.scope}`,
  source: folder.source,
  scope: folder.scope,
  path: root,
  problem: `Visor reads up to ${DEFINITION_COUNT_LIMIT} councils and ${ENTRY_LIMIT} files in ${root}, so councils past them are left out.`,
  body: '',
});

/** A council's description and lineup from its parsed file, or what's wrong with it. */
export const councilOf = (
  name: string,
  parsed: Exclude<ParsedPrompt, { kind: 'other' }>,
  reviewer: string | undefined,
): Pick<CouncilEntry, 'description' | 'lineup' | 'problem' | 'body'> => {
  if (parsed.kind === 'problem') return { problem: parsed.problem, body: '' };

  const { description } = parsed.fields;
  const described = typeof description === 'string' && description.trim() ? { description } : {};

  if (!DEFINITION_NAME.test(name))
    return {
      ...described,
      problem: 'Name its file with letters, digits, dots, dashes or underscores.',
      body: '',
    };

  try {
    return { ...described, lineup: lineupOf(parsed.fields.bestOfN, reviewer), body: parsed.body };
  } catch (error) {
    return { ...described, problem: (error as Error).message, body: '' };
  }
};

// Named by its file's own name in the folder, a link's rather than what it leads to, as a
// subagent is.
const definitionOf = (
  folder: CouncilFolder,
  { real: path, file, parsed }: FoundCouncil,
  reviewer: string | undefined,
): CouncilEntry => {
  const name = basename(file);

  return {
    name,
    source: folder.source,
    scope: folder.scope,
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

/** A council file in a folder, as the walk found it. */
export type FoundCouncil = Found & { parsed: Exclude<ParsedPrompt, { kind: 'other' }> };

/**
 * A folder's council files in the order the walk finds them, and what the list says when the walk
 * stops short. Only councils count toward the limit; every other prompt is passed over.
 */
export const findCouncils = async (folder: CouncilFolder) => {
  const root = await folderRoot(folder.path);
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

  return { councils, ...(walk.cut ? { limit: limitEntry(folder, root) } : {}) };
};

const readFolder = async (folder: CouncilFolder, reviewer: string | undefined) => {
  const { councils, limit } = await findCouncils(folder);
  const entries = councils.map((found) => definitionOf(folder, found, reviewer));

  return limit ? [...entries, limit] : entries;
};

const readFolders = async (folders: readonly CouncilFolder[], reviewer: string | undefined) =>
  (await Promise.all(folders.map((folder) => readFolder(folder, reviewer)))).flat();

/** Where a conversation's project councils come from: its worktree, else its source checkout. */
export type CouncilScope = { workspace?: string; sourceProject?: string };

/**
 * The councils a conversation can start: Pi's prompts with a `bestOfN` block and Visor's own, global
 * then the project's, a later folder's council replacing an earlier one's of the same name. A file
 * with a mistake is listed with its problem and never hides the rest. The project's come from its
 * worktree, or from its source checkout when the worktree has none, as subagents do. `agents` are
 * the enabled subagents, for a reviewer that names none to be the one named Reviewer.
 */
export const loadCouncilCatalog = async (
  folders: CouncilFolders,
  scope: CouncilScope,
  agents: readonly string[],
) => {
  const reviewer = agents.find((name) => name.toLowerCase() === 'reviewer');
  const entries = await readFolders(councilFolders(folders), reviewer);

  for (const project of new Set([scope.workspace, scope.sourceProject].filter(Boolean))) {
    const local = await readFolders(councilFolders(folders, project).slice(2), reviewer);

    if (!local.length) continue;

    entries.push(...local);
    break;
  }

  const councils = new Map(entries.map((entry) => [entry.name, entry]));

  return [...councils.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/** A council as the `@` menu and the list route give it, without its body. */
export const publicDefinition = ({ body: _body, ...definition }: CouncilEntry): CouncilDefinition =>
  definition;
