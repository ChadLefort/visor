import { readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import {
  defineDoc,
  defineExtension,
  type DocumentReader,
  type PromptInput,
  section,
  type ToolExecutionApi,
} from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { INSTRUCTIONS_LIMIT } from '@visor/shared/instructions';
import { contains } from '@visor/shared/paths.node';

import { refuseIgnored } from '@/server/code/files/code-access';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { canonicalPath } from '@/server/files/access';
import { hiddenBy, type SandboxRule } from '@/server/sandbox/rules';
import { readOwnedItem } from '@/server/workflow/documents';

const logger = getLogger(['visor', 'instructions']);

/** A folder's instructions file: the first of these that's there, as Pi in the terminal reads them. */
export const PROJECT_INSTRUCTION_NAMES = ['AGENTS.md', 'CLAUDE.md'] as const;

// Enough for a deep tree, and a bound on what one conversation's reads can add to every prompt.
const NESTED_LIMIT = 30;

const PROJECT_PREFACE =
  "The instructions of the project this conversation works in. They are more specific than the owner's global instructions, so they win where the two disagree.";

const FOLDER_PREFACE =
  "Instructions from folders of the project this conversation has worked in. Each applies to work under its folder, and wins over the project's own where the two disagree.";

// Always there in a project, so a folder's file joining later changes this one section. A section
// that first appears mid-conversation makes Pi Durable send every section again.
const FOLDER_WAITING =
  'A folder of this project can have an AGENTS.md or CLAUDE.md of its own. Visor adds it here once you use read, edit or write on a file under that folder. Commands and searches do not add one.';

/** The folders' instructions files a conversation's file reads and edits have reached, by path from the project's root. */
export const ProjectInstructionsDoc = defineDoc<{ nested: string[] }>({
  kind: 'durable.project-instructions',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ nested: [] }),
});

const isFile = (path: string) =>
  stat(path).then(
    (info) => info.isFile(),
    () => false,
  );

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const instructionsIn = async (folder: string) => {
  for (const name of PROJECT_INSTRUCTION_NAMES)
    if (await isFile(join(folder, name))) return join(folder, name);

  return undefined;
};

type Places = {
  /** The owner's home, which is never a project, nor is anything above it. */
  home: string;
  /** Visor's profile, whose chat folders hold no project. */
  profile: string;
};

/**
 * The project a folder is in: the nearest folder up from it holding `.git`, a file in a worktree,
 * or the folder itself outside a repository. Home and the profile have none.
 */
export const projectRootOf = async (folder: string, { home, profile }: Places) => {
  if (contains(folder, home) || contains(profile, folder)) return undefined;

  for (let at = resolve(folder); at !== dirname(at) && !contains(at, home); at = dirname(at))
    if (await exists(join(at, '.git'))) return at;

  return resolve(folder);
};

// Every folder from `top` down to `bottom`, which is inside it.
const foldersBetween = (top: string, bottom: string) => {
  const steps = relative(top, bottom).split(sep).filter(Boolean);

  return steps.map((_, index) => join(top, ...steps.slice(0, index + 1)));
};

/** The project's own instructions for work in `folder`: its root's, then each folder's on the way down. */
export const projectInstructionFiles = async (folder: string, places: Places) => {
  const root = await projectRootOf(folder, places);

  if (!root) return { root, files: [] };

  const found = await Promise.all(
    [root, ...foldersBetween(root, resolve(folder))].map(instructionsIn),
  );

  return { root, files: found.flatMap((path) => (path ? [relative(root, path)] : [])) };
};

/**
 * The instructions files of the folders between a conversation's own folder and a file it used
 * there, outermost first, by path from the project's root.
 */
export const folderInstructionFiles = async (
  folder: string,
  file: string,
  places: Places,
  known: readonly string[] = [],
) => {
  const root = await projectRootOf(folder, places);

  if (!root || !contains(folder, file) || resolve(folder) === resolve(dirname(file))) return [];

  const found = (
    await Promise.all(foldersBetween(resolve(folder), resolve(dirname(file))).map(instructionsIn))
  )
    .flatMap((path) => (path ? [relative(root, path)] : []))
    // One the conversation has already taken on needs no second look, nor Git's word on it.
    .filter((path) => !known.includes(path));

  if (!found.length) return [];

  // A folder Git ignores, like node_modules, holds someone else's instructions, not the project's.
  // An ignored file in a folder that isn't still counts, as a copied setup file is.
  const ignored = await refuseIgnored(
    root,
    found.map((path) => `${dirname(path)}/`),
  ).catch((): string[] => []);

  return found.filter((path) => !ignored.includes(`${dirname(path)}/`));
};

const CUT = '\n\n[Cut here: the file is longer than Visor loads.]';

// Two full files' worth for each of the project's section and the folders'.
const SECTION_LIMIT = INSTRUCTIONS_LIMIT * 2;

const LEFT_OUT =
  "[More files are left out: these are as much as Visor loads. Read a folder's file yourself when you work there.]";

type Reading = Places & {
  /** The owner's global AGENTS.md, which the global section already holds. */
  globalFile: string;
  rules: readonly SandboxRule[];
};

// A file's text under its path, or nothing for one that's gone, empty, the global file again, or
// hidden from a sandboxed conversation, whatever it links to.
const readInstructions = async (
  root: string,
  path: string,
  sandboxed: boolean,
  { globalFile, rules }: Reading,
) => {
  try {
    const real = canonicalPath(join(root, path));

    if (real === canonicalPath(globalFile) || (sandboxed && hiddenBy(rules, real)))
      return undefined;

    const text = (await readFile(real, 'utf8')).trim();

    if (!text) return undefined;

    const shown =
      text.length > INSTRUCTIONS_LIMIT ? `${text.slice(0, INSTRUCTIONS_LIMIT)}${CUT}` : text;

    return `From ${path}:\n\n${shown}`;
  } catch {
    // A file that's gone, a folder in its place or a broken link never stops the conversation.
    return undefined;
  }
};

const render = async (
  preface: string,
  root: string,
  paths: readonly string[],
  sandboxed: boolean,
  reading: Reading,
) => {
  const texts = (
    await Promise.all(paths.map((path) => readInstructions(root, path, sandboxed, reading)))
  ).flatMap((text) => (text ? [text] : []));

  // As many as fit, so a deep tree's files can't crowd out the conversation itself.
  const fitting = texts.filter(
    (_, index) =>
      texts.slice(0, index + 1).reduce((sum, text) => sum + text.length, 0) <= SECTION_LIMIT,
  );

  if (!fitting.length) return undefined;

  return [preface, ...fitting, ...(fitting.length < texts.length ? [LEFT_OUT] : [])].join('\n\n');
};

const sandboxedOf = async (read: DocumentReader, input: PromptInput, context: Context) =>
  (await readOwnedItem(read, input.conversationId, context)).item?.sandboxed === true;

/**
 * A project's own AGENTS.md or CLAUDE.md in every conversation that works there, read each request
 * so a save reaches the next reply, and after it the instructions of the folders the conversation's
 * file tools have reached.
 */
export const createProjectInstructionsExtension = (reading: Reading) =>
  defineExtension({
    name: 'durable.project-instructions',
    sections: [
      section('project_instructions', async (input, context) => {
        const folder = input.env?.cwd;
        const { root, files } = folder ? await projectInstructionFiles(folder, reading) : {};

        if (!root || !files?.length) return undefined;

        const sandboxed = await sandboxedOf(input.read, input, context);

        return render(PROJECT_PREFACE, root, files, sandboxed, reading);
      }),
      section('folder_instructions', async (input, context) => {
        const folder = input.env?.cwd;
        const root = folder && (await projectRootOf(folder, reading));

        const { nested = [] } =
          (await input.read.snapshot(ProjectInstructionsDoc, input.conversationId, context)) ?? {};

        if (!root) return undefined;

        if (!nested.length) return FOLDER_WAITING;

        const sandboxed = await sandboxedOf(input.read, input, context);

        return render(FOLDER_PREFACE, root, nested, sandboxed, reading);
      }),
    ],
  });

type FileUse = Pick<ToolExecutionApi, 'conversationId' | 'snapshot' | 'commit'>;

/**
 * Remembers the instructions files of the folders a file tool just reached, so the conversation's
 * next request carries them. Nothing is written unless one is new.
 */
export const createFolderInstructionsNote =
  (places: Places) => async (folder: string, path: string, api: FileUse, context: Context) => {
    // The tool has done its work by now, so a failure here is logged, never the tool's.
    try {
      const known =
        (await api.snapshot(ProjectInstructionsDoc, api.conversationId, context))?.nested ?? [];

      if (known.length >= NESTED_LIMIT) return;

      const found = await folderInstructionFiles(folder, resolve(folder, path), places, known);

      if (!found.length) return;

      await api.commit(async (tx) => {
        const doc = await tx.doc(ProjectInstructionsDoc, api.conversationId);

        doc.nested = [...new Set([...doc.nested, ...found])].slice(0, NESTED_LIMIT);
      }, context);
    } catch (error) {
      logger.warn("A folder's instructions could not be noted: {error}", { error });
    }
  };

export type FolderInstructionsNote = ReturnType<typeof createFolderInstructionsNote>;
