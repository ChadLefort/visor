import { unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  CouncilCheckSchema,
  CouncilCreateSchema,
  CouncilRemoveSchema,
  CouncilRenameSchema,
  CouncilSaveSchema,
} from '@visor/shared/agents/council-files';
import type { CouncilCheck, CouncilFile, CouncilFiles } from '@visor/shared/agents/council-files';
import type { SubagentDirectory } from '@visor/shared/agents/subagent-files';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { councilDirectories, councilOf, findCouncils, parsePrompt } from '~/server/council/catalog';
import type { CouncilDirectories, CouncilDirectory, FoundCouncil } from '~/server/council/catalog';
import { requireProject } from '~/server/repositories/repositories';
import { readFrontmatter } from '~/server/workflow/definition-catalog';

import {
  checkSize,
  createFile,
  distinctDirectories,
  readContent,
  renameFile,
  requireFile,
  requireReadable,
  withPrecedence,
} from './definition-files';
import { linkTarget } from './instructions';

const REQUEST_ERROR = 'Name a council, its directory and its text, up to 64 KB.';

export const parseCouncilSave = (input: unknown) =>
  parseRequest(CouncilSaveSchema, input, REQUEST_ERROR);

export const parseCouncilCreate = (input: unknown) => parseRequest(CouncilCreateSchema, input);

export const parseCouncilRename = (input: unknown) => parseRequest(CouncilRenameSchema, input);

export const parseCouncilRemove = (input: unknown) =>
  parseRequest(CouncilRemoveSchema, input, REQUEST_ERROR);

export const parseCouncilCheck = (input: unknown) =>
  parseRequest(CouncilCheckSchema, input, REQUEST_ERROR);

const KEEP_BEST_OF_N = 'Keep the bestOfN block, or this stops being a council.';

export const COUNCIL_TEMPLATE = `---
description: Two independent reviews of the changes, checked by a third.
bestOfN:
  worktree: false
  reviewerContext: compact
  workers:
    - agent: Reviewer
      count: 2
  reviewers:
    - agent: Reviewer
---

Review the changes for this request: $@
`;

export const checkCouncil = (name: string, text: string): CouncilCheck =>
  checkSize(text, () => {
    const parsed = parsePrompt(text);

    if (parsed.kind === 'other') {
      return {
        error:
          readFrontmatter(text).kind === 'malformed'
            ? "Its front matter isn't valid YAML."
            : KEEP_BEST_OF_N,
      };
    }

    const { description, lineup, problem } = councilOf(name, parsed, undefined);

    if (!lineup) return { error: problem ?? 'Visor could not read it.' };

    return { look: { ...(description ? { description } : {}), lineup } };
  });

const placeOf = ({ source, scope, path }: CouncilDirectory): SubagentDirectory => ({
  scope,
  folder: source,
  path,
});

// oxlint-disable-next-line visor/comments
// Where it is through the directory as the owner set it, so a link in it is seen as one.
const pathOf = (directory: CouncilDirectory, found: FoundCouncil) =>
  join(directory.path, `${found.file}.md`);

// Conversations call it by its file's own name, a link's rather than its target's, as the catalog
// does.
const rowOf = async (directory: CouncilDirectory, found: FoundCouncil): Promise<CouncilFile> => {
  const name = basename(found.file);
  const path = pathOf(directory, found);
  const target = await linkTarget(path);

  return {
    scope: directory.scope,
    folder: directory.source,
    name,
    file: found.file,
    path,
    ...(target ? { target } : {}),
    ...(await readContent(path, (text) => checkCouncil(name, text))),
  };
};

const readDirectory = async (directory: CouncilDirectory) => {
  const { councils, limit } = await findCouncils(directory);

  return {
    rows: await Promise.all(councils.map((found) => rowOf(directory, found))),
    limits: limit?.problem ? [{ ...placeOf(directory), problem: limit.problem }] : [],
  };
};

type Place = { project?: string; folder: SubagentDirectory['folder']; file: string };

type CouncilFileSources = {
  folders: CouncilDirectories;
  projects: () => Promise<string[]>;
};

/**
 * The owner's council files, as Settings lists and edits them: Pi's prompts with a `bestOfN` block
 * and Visor's own, every project's and, for one of their projects, its own. A save writes through a
 * link; a rename or delete acts on the link itself and leaves what it points to.
 */
export const createCouncilFiles = ({ folders: directories, projects }: CouncilFileSources) => {
  const directoriesFor = async (project?: string) => {
    if (project) requireProject(await projects(), project);

    return councilDirectories(directories, project);
  };

  const directoryOf = async (project: string | undefined, kind: Place['folder']) => {
    const scope = project ? 'project' : 'global';

    const found = (await directoriesFor(project)).find(
      (it) => it.scope === scope && it.source === kind,
    );

    if (!found) throw new RequestError('invalid-request', REQUEST_ERROR);

    return found;
  };

  // oxlint-disable-next-line visor/comments
  // A file among the councils the directory's walk finds, never a path the request made up.
  const locate = async ({ project, folder: kind, file }: Place) => {
    const directory = await directoryOf(project, kind);
    const found = (await findCouncils(directory)).councils.findLast((it) => it.file === file);

    if (!found) throw new RequestError('not-found', `${file}.md isn't in that directory any more.`);

    const path = pathOf(directory, found);

    await requireFile(path, file);

    return { folder: directory, found, path };
  };

  return {
    list: async (project?: string): Promise<CouncilFiles> => {
      const shown = await distinctDirectories(await directoriesFor(project));
      const read = await Promise.all(shown.map(readDirectory));

      return {
        folders: shown.map(placeOf),
        files: withPrecedence(read.map((directory) => directory.rows)),
        limits: read.flatMap((directory) => directory.limits),
      };
    },
    save: async (input: Place & { text: string }) => {
      const { folder: directory, found, path } = await locate(input);

      requireReadable(checkCouncil(basename(found.file), input.text));
      await writeFile(path, input.text);

      return rowOf(directory, found);
    },
    create: async ({ project, name }: { project?: string; name: string }) => {
      const directory = await directoryOf(project, 'visor');

      await createFile(directory.path, name, COUNCIL_TEMPLATE);

      return rowOf(directory, (await locate({ project, folder: 'visor', file: name })).found);
    },
    rename: async (input: Place & { to: string }) => {
      const { folder: directory, path } = await locate(input);

      await renameFile(path, input.to);

      const file = `${input.file.slice(0, input.file.lastIndexOf('/') + 1)}${input.to}`;

      return rowOf(directory, (await locate({ ...input, file })).found);
    },
    remove: async (input: Place) => {
      await unlink((await locate(input)).path);
    },
  };
};

export type CouncilFileActions = ReturnType<typeof createCouncilFiles>;
