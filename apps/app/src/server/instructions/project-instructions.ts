import { readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineExtension, section } from '@earendil-works/pi-durable';
import type { DocumentReader, PromptInput, ToolExecutionApi } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { INSTRUCTIONS_LIMIT } from '@visor/shared/agents/instructions';
import { contains } from '@visor/shared/profile/paths.node';

import { refuseIgnored } from '~/server/code/files/code-access';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { canonicalPath } from '~/server/files/access';
import { hiddenBy } from '~/server/sandbox/rules';
import type { SandboxRule } from '~/server/sandbox/rules';
import { readOwnedItem } from '~/server/workflow/documents';

const logger = getLogger(['visor', 'instructions']);

export const PROJECT_INSTRUCTION_NAMES = ['AGENTS.md', 'CLAUDE.md'] as const;

// Enough for a deep tree, and a bound on what one conversation's reads can add to every prompt.
const NESTED_LIMIT = 30;

const PROJECT_PREFACE =
  "The instructions of the project this conversation works in. They are more specific than the owner's global instructions, so they win where the two disagree.";

const DIRECTORY_PREFACE =
  "Instructions from directories of the project this conversation has worked in. Each applies to work under its directory, and wins over the project's own where the two disagree.";

// oxlint-disable-next-line visor/comments
// Always there in a project, so a directory's file joining later changes this one section. A section
// that first appears mid-conversation makes Pi Durable send every section again.
const DIRECTORY_WAITING =
  'A directory of this project can have an AGENTS.md or CLAUDE.md of its own. Visor adds it here once you use read, edit or write on a file under that directory. Commands and searches do not add one.';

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

const instructionsIn = async (directory: string) => {
  for (const name of PROJECT_INSTRUCTION_NAMES) {
    if (await isFile(join(directory, name))) return join(directory, name);
  }

  return undefined;
};

type Places = {
  home: string;
  profile: string;
};

export const projectRootOf = async (directory: string, { home, profile }: Places) => {
  if (contains(directory, home) || contains(profile, directory)) return undefined;

  for (let at = resolve(directory); at !== dirname(at) && !contains(at, home); at = dirname(at)) {
    if (await exists(join(at, '.git'))) return at;
  }

  return resolve(directory);
};

const directoriesBetween = (top: string, bottom: string) => {
  const steps = relative(top, bottom).split(sep).filter(Boolean);

  return steps.map((_, index) => join(top, ...steps.slice(0, index + 1)));
};

export const projectInstructionFiles = async (directory: string, places: Places) => {
  const root = await projectRootOf(directory, places);

  if (!root) return { root, files: [] };

  const found = await Promise.all(
    [root, ...directoriesBetween(root, resolve(directory))].map(instructionsIn),
  );

  return { root, files: found.flatMap((path) => (path ? [relative(root, path)] : [])) };
};

export const directoryInstructionFiles = async (
  directory: string,
  file: string,
  places: Places,
  known: readonly string[] = [],
) => {
  const root = await projectRootOf(directory, places);

  if (!root || !contains(directory, file) || resolve(directory) === resolve(dirname(file))) {
    return [];
  }

  const found = (
    await Promise.all(
      directoriesBetween(resolve(directory), resolve(dirname(file))).map(instructionsIn),
    )
  )
    .flatMap((path) => (path ? [relative(root, path)] : []))
    .filter((path) => !known.includes(path));

  if (!found.length) return [];

  // oxlint-disable-next-line visor/comments
  // A directory Git ignores, like node_modules, holds someone else's instructions, not the project's.
  // An ignored file in a directory that isn't still counts, as a copied setup file is.
  const ignored = await refuseIgnored(
    root,
    found.map((path) => `${dirname(path)}/`),
  ).catch((): string[] => []);

  return found.filter((path) => !ignored.includes(`${dirname(path)}/`));
};

const CUT = '\n\n[Cut here: the file is longer than Visor loads.]';

const SECTION_LIMIT = INSTRUCTIONS_LIMIT * 2;

const LEFT_OUT =
  "[More files are left out: these are as much as Visor loads. Read a directory's file yourself when you work there.]";

type Reading = Places & {
  globalFile: string;
  rules: readonly SandboxRule[];
};

const readInstructions = async (
  root: string,
  path: string,
  sandboxed: boolean,
  { globalFile, rules }: Reading,
) => {
  try {
    const real = canonicalPath(join(root, path));

    if (real === canonicalPath(globalFile) || (sandboxed && hiddenBy(rules, real))) {
      return undefined;
    }

    const text = (await readFile(real, 'utf8')).trim();

    if (!text) return undefined;

    const shown =
      text.length > INSTRUCTIONS_LIMIT ? `${text.slice(0, INSTRUCTIONS_LIMIT)}${CUT}` : text;

    return `From ${path}:\n\n${shown}`;
  } catch {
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

export const createProjectInstructionsExtension = (reading: Reading) =>
  defineExtension({
    name: 'durable.project-instructions',
    sections: [
      section('project_instructions', async (input, context) => {
        const directory = input.env?.cwd;
        const { root, files } = directory ? await projectInstructionFiles(directory, reading) : {};

        if (!root || !files?.length) return undefined;

        const sandboxed = await sandboxedOf(input.read, input, context);

        return render(PROJECT_PREFACE, root, files, sandboxed, reading);
      }),
      section('folder_instructions', async (input, context) => {
        const directory = input.env?.cwd;
        const root = directory && (await projectRootOf(directory, reading));

        const { nested = [] } =
          (await input.read.snapshot(ProjectInstructionsDoc, input.conversationId, context)) ?? {};

        if (!root) return undefined;

        if (!nested.length) return DIRECTORY_WAITING;

        const sandboxed = await sandboxedOf(input.read, input, context);

        return render(DIRECTORY_PREFACE, root, nested, sandboxed, reading);
      }),
    ],
  });

type FileUse = Pick<ToolExecutionApi, 'conversationId' | 'snapshot' | 'commit'>;

export const createDirectoryInstructionsNote =
  (places: Places) => async (directory: string, path: string, api: FileUse, context: Context) => {
    // The tool has done its work by now, so a failure here is logged, never the tool's.
    try {
      const known =
        (await api.snapshot(ProjectInstructionsDoc, api.conversationId, context))?.nested ?? [];

      if (known.length >= NESTED_LIMIT) return;

      const found = await directoryInstructionFiles(
        directory,
        resolve(directory, path),
        places,
        known,
      );

      if (!found.length) return;

      await api.commit(async (tx) => {
        const doc = await tx.doc(ProjectInstructionsDoc, api.conversationId);

        doc.nested = [...new Set([...doc.nested, ...found])].slice(0, NESTED_LIMIT);
      }, context);
    } catch (error) {
      logger.warn("A directory's instructions could not be noted: {error}", { error });
    }
  };

export type DirectoryInstructionsNote = ReturnType<typeof createDirectoryInstructionsNote>;
