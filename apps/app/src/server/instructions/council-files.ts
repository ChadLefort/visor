import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  type CouncilCheck,
  CouncilCheckSchema,
  CouncilCreateSchema,
  type CouncilFile,
  type CouncilFiles,
  CouncilRemoveSchema,
  CouncilRenameSchema,
  CouncilSaveSchema,
} from '@visor/shared/council-files';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { SUBAGENT_FILE_LIMIT, type SubagentFolder } from '@visor/shared/subagent-files';

import {
  type CouncilFolder,
  type CouncilFolders,
  councilFolders,
  councilOf,
  findCouncils,
  type FoundCouncil,
  parsePrompt,
} from '@/server/council/catalog';
import { requireProject } from '@/server/repositories/repositories';
import { readFrontmatter } from '@/server/workflow/subagents/agent-catalog';

import { linkTarget } from './instructions';
import {
  distinctFolders,
  readContent,
  requireFile,
  taken,
  TOO_LARGE,
  withPrecedence,
} from './subagent-files';

const REQUEST_ERROR = 'Name a council, its folder and its text, up to 64 KB.';

export const parseCouncilSave = (input: unknown) =>
  parseRequest(CouncilSaveSchema, input, REQUEST_ERROR);

export const parseCouncilCreate = (input: unknown) => parseRequest(CouncilCreateSchema, input);

export const parseCouncilRename = (input: unknown) => parseRequest(CouncilRenameSchema, input);

export const parseCouncilRemove = (input: unknown) =>
  parseRequest(CouncilRemoveSchema, input, REQUEST_ERROR);

export const parseCouncilCheck = (input: unknown) =>
  parseRequest(CouncilCheckSchema, input, REQUEST_ERROR);

const KEEP_BEST_OF_N = 'Keep the bestOfN block, or this stops being a council.';

/** A new council's text: two reviews of the changes and a third that checks them, as it is. */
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

/** What Visor reads from a council's text, the way the catalog reads the file. */
export const checkCouncil = (name: string, text: string): CouncilCheck => {
  if (Buffer.byteLength(text) > SUBAGENT_FILE_LIMIT) return { error: TOO_LARGE };

  const parsed = parsePrompt(text);

  if (parsed.kind === 'other')
    return {
      error:
        readFrontmatter(text).kind === 'malformed'
          ? "Its front matter isn't valid YAML."
          : KEEP_BEST_OF_N,
    };

  const { description, lineup, problem } = councilOf(name, parsed, undefined);

  if (!lineup) return { error: problem ?? 'Visor could not read it.' };

  return { look: { ...(description ? { description } : {}), lineup } };
};

const placeOf = ({ source, scope, path }: CouncilFolder): SubagentFolder => ({
  scope,
  folder: source,
  path,
});

// Where it is through the folder as the owner set it, so a link in it is seen as one.
const pathOf = (folder: CouncilFolder, found: FoundCouncil) =>
  join(folder.path, `${found.file}.md`);

// Conversations call it by its file's own name, a link's rather than its target's, as the catalog
// does.
const rowOf = async (folder: CouncilFolder, found: FoundCouncil): Promise<CouncilFile> => {
  const name = basename(found.file);
  const path = pathOf(folder, found);
  const target = await linkTarget(path);

  return {
    scope: folder.scope,
    folder: folder.source,
    name,
    file: found.file,
    path,
    ...(target ? { target } : {}),
    ...(await readContent(path, (text) => checkCouncil(name, text))),
  };
};

const readFolder = async (folder: CouncilFolder) => {
  const { councils, limit } = await findCouncils(folder);

  return {
    rows: await Promise.all(councils.map((found) => rowOf(folder, found))),
    limits: limit?.problem ? [{ ...placeOf(folder), problem: limit.problem }] : [],
  };
};

type Place = { project?: string; folder: SubagentFolder['folder']; file: string };

type CouncilFileSources = {
  /** Pi's prompts folder and the `councils` folder in Visor's profile. */
  folders: CouncilFolders;
  /** The owner's project folders, the only ones a project's councils are edited in. */
  projects: () => Promise<string[]>;
};

/**
 * The owner's council files, as Settings lists and edits them: Pi's prompts with a `bestOfN` block
 * and Visor's own, every project's and, for one of their projects, its own. A save writes through a
 * link; a rename or delete acts on the link itself and leaves what it points to.
 */
export const createCouncilFiles = ({ folders, projects }: CouncilFileSources) => {
  const foldersFor = async (project?: string) => {
    if (project) requireProject(await projects(), project);

    return councilFolders(folders, project);
  };

  const folderOf = async (project: string | undefined, kind: Place['folder']) => {
    const scope = project ? 'project' : 'global';

    const found = (await foldersFor(project)).find(
      (it) => it.scope === scope && it.source === kind,
    );

    if (!found) throw new RequestError('invalid-request', REQUEST_ERROR);

    return found;
  };

  // A file among the councils the folder's walk finds, never a path the request made up.
  const locate = async ({ project, folder: kind, file }: Place) => {
    const folder = await folderOf(project, kind);
    const found = (await findCouncils(folder)).councils.findLast((it) => it.file === file);

    if (!found) throw new RequestError('not-found', `${file}.md isn't in that folder any more.`);

    const path = pathOf(folder, found);

    await requireFile(path, file);

    return { folder, found, path };
  };

  return {
    list: async (project?: string): Promise<CouncilFiles> => {
      const shown = await distinctFolders(await foldersFor(project));
      const read = await Promise.all(shown.map(readFolder));

      return {
        folders: shown.map(placeOf),
        files: withPrecedence(read.map((folder) => folder.rows)),
        limits: read.flatMap((folder) => folder.limits),
      };
    },
    save: async (input: Place & { text: string }) => {
      const { folder, found, path } = await locate(input);
      const checked = checkCouncil(basename(found.file), input.text);

      if ('error' in checked) throw new RequestError('invalid-request', checked.error);

      await writeFile(path, input.text);

      return rowOf(folder, found);
    },
    create: async ({ project, name }: { project?: string; name: string }) => {
      const folder = await folderOf(project, 'visor');

      await mkdir(folder.path, { recursive: true });

      if (await taken(folder.path, name))
        throw new RequestError('invalid-request', `${name} is already in that folder.`);

      await writeFile(join(folder.path, `${name}.md`), COUNCIL_TEMPLATE, { flag: 'wx' });

      return rowOf(folder, (await locate({ project, folder: 'visor', file: name })).found);
    },
    rename: async (input: Place & { to: string }) => {
      const { folder, path } = await locate(input);
      const directory = dirname(path);

      if (await taken(directory, input.to, basename(path, '.md')))
        throw new RequestError('invalid-request', `${input.to} is already in that folder.`);

      await rename(path, join(directory, `${input.to}.md`));

      const file = `${input.file.slice(0, input.file.lastIndexOf('/') + 1)}${input.to}`;

      return rowOf(folder, (await locate({ ...input, file })).found);
    },
    remove: async (input: Place) => {
      await unlink((await locate(input)).path);
    },
  };
};

export type CouncilFileActions = ReturnType<typeof createCouncilFiles>;
