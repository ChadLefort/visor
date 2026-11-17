import { readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { COUNCIL_NAME, type CouncilDefinition } from '@visor/shared/council';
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

type Folder = Pick<CouncilDefinition, 'source' | 'scope'> & { path: string };

/** The folders councils come from, lowest first: a later one's council replaces an earlier one's. */
const councilFolders = (global: CouncilFolders, project?: string): Folder[] => [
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

const parsePrompt = (content: string): ParsedPrompt => {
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

// Every Markdown file under a folder, by name, through links, a few folders deep at most, until
// the walk has looked at as many entries as it may.
async function* markdownFiles(folder: string, walk: Walk, depth = 0): AsyncGenerator<string> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);

  for (const entry of entries.sort((first, second) => first.name.localeCompare(second.name))) {
    if (++walk.entries > ENTRY_LIMIT) {
      walk.cut = true;

      return;
    }

    const path = await realpath(join(folder, entry.name)).catch(() => undefined);

    if (!path) continue;

    if (entry.name.endsWith('.md')) yield path;
    else if (depth < MAX_DEPTH && (entry.isDirectory() || entry.isSymbolicLink()))
      yield* markdownFiles(path, walk, depth + 1);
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
const limitEntry = (folder: Folder, root: string): CouncilEntry => ({
  name: `more-in-${folder.source}-${folder.scope}`,
  source: folder.source,
  scope: folder.scope,
  path: root,
  problem: `Visor reads up to ${DEFINITION_COUNT_LIMIT} councils and ${ENTRY_LIMIT} files in ${root}, so councils past them are left out.`,
  body: '',
});

const definitionOf = (
  folder: Folder,
  path: string,
  parsed: Exclude<ParsedPrompt, { kind: 'other' }>,
  reviewer: string | undefined,
): CouncilEntry => {
  const name = basename(path, '.md');
  const base = { name, source: folder.source, scope: folder.scope, path };

  if (parsed.kind === 'problem') return { ...base, problem: parsed.problem, body: '' };

  const { description } = parsed.fields;
  const described = typeof description === 'string' && description.trim() ? { description } : {};

  if (!COUNCIL_NAME.test(name))
    return {
      ...base,
      ...described,
      problem: 'Name its file with letters, digits, dots, dashes or underscores.',
      body: '',
    };

  try {
    return {
      ...base,
      ...described,
      lineup: lineupOf(parsed.fields.bestOfN, reviewer),
      body: parsed.body,
    };
  } catch (error) {
    return { ...base, ...described, problem: (error as Error).message, body: '' };
  }
};

const readPrompt = (path: string) =>
  readStampedFile(parsedPrompts, basename(path, '.md'), path, parsePrompt).catch(
    (error: unknown) => {
      logger.warning('A prompt could not be read as a council: {error}', { error });

      return { kind: 'other' } as const;
    },
  );

// Only councils count toward the limit; every other prompt is passed over.
const readFolder = async (folder: Folder, reviewer: string | undefined) => {
  const root = await folderRoot(folder.path);
  const entries: CouncilEntry[] = [];
  const walk: Walk = { entries: 0, cut: false };

  if (!root) return entries;

  for await (const path of markdownFiles(root, walk)) {
    const parsed = await readPrompt(path);

    if (parsed.kind === 'other') continue;

    if (entries.length === DEFINITION_COUNT_LIMIT) {
      walk.cut = true;
      break;
    }

    entries.push(definitionOf(folder, path, parsed, reviewer));
  }

  return walk.cut ? [...entries, limitEntry(folder, root)] : entries;
};

const readFolders = async (folders: readonly Folder[], reviewer: string | undefined) =>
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
