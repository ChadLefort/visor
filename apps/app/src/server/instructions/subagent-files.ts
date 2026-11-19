import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { extname, join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import {
  SUBAGENT_FILE_LIMIT,
  type SubagentCheck,
  SubagentCheckSchema,
  SubagentCreateSchema,
  type SubagentFile,
  type SubagentFiles,
  type SubagentFolder,
  type SubagentFolderKind,
  SubagentRemoveSchema,
  SubagentRenameSchema,
  SubagentSaveSchema,
} from '@visor/shared/subagent-files';
import { modelReference } from '@visor/shared/types';

import { requireProject } from '@/server/repositories/repositories';
import { agentFolders, parseAgentDefinition } from '@/server/workflow/subagents/agent-catalog';

import { canWrite, linkTarget } from './instructions';

const REQUEST_ERROR = 'Name a subagent, its folder and its text, up to 64 KB.';

export const parseSubagentSave = (input: unknown) =>
  parseRequest(SubagentSaveSchema, input, REQUEST_ERROR);

export const parseSubagentCreate = (input: unknown) => parseRequest(SubagentCreateSchema, input);

export const parseSubagentRename = (input: unknown) => parseRequest(SubagentRenameSchema, input);

export const parseSubagentRemove = (input: unknown) =>
  parseRequest(SubagentRemoveSchema, input, REQUEST_ERROR);

export const parseSubagentCheck = (input: unknown) =>
  parseRequest(SubagentCheckSchema, input, REQUEST_ERROR);

export const TOO_LARGE = "It's over 64 KB, more than a definition can hold.";
const NOT_MARKDOWN = 'Its link leads to something other than a .md file.';

/** What Visor reads from a definition's text, the way the catalog reads the file. */
export const checkSubagent = (name: string, text: string): SubagentCheck => {
  if (Buffer.byteLength(text) > SUBAGENT_FILE_LIMIT) return { error: TOO_LARGE };

  try {
    const { description, color, icon, model, thinking, enabled } = parseAgentDefinition(name, text);

    return {
      look: {
        description,
        enabled,
        ...(color ? { color } : {}),
        ...(icon ? { icon } : {}),
        ...(model ? { model: modelReference(model.provider, model.modelId) } : {}),
        ...(thinking ? { thinking } : {}),
      },
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Visor could not read it.' };
  }
};

/** A file's text and what `check` makes of it, or why the catalog can't read the file at all. */
export const readContent = async <C extends object>(path: string, check: (text: string) => C) => {
  try {
    const real = await realpath(path);

    if (extname(real) !== '.md') return { writable: false, text: '', error: NOT_MARKDOWN };

    const info = await stat(real);

    if (!info.isFile() || info.size > SUBAGENT_FILE_LIMIT)
      return { writable: false, text: '', error: info.isFile() ? TOO_LARGE : "It isn't a file." };

    const text = await readFile(real, 'utf8');

    return { writable: await canWrite(real), text, ...check(text) };
  } catch {
    return { writable: false, text: '', error: "Visor can't read it." };
  }
};

const readRow = async (folder: SubagentFolder, name: string): Promise<SubagentFile> => {
  const path = join(folder.path, `${name}.md`);
  const target = await linkTarget(path);

  return {
    scope: folder.scope,
    folder: folder.folder,
    name,
    path,
    ...(target ? { target } : {}),
    ...(await readContent(path, (text) => checkSubagent(name, text))),
  };
};

const entriesOf = async (directory: string) => {
  try {
    return await readdir(directory);
  } catch (error) {
    if (isMissing(error)) return [];

    throw new RequestError('unavailable', `Visor can't read ${directory}.`, { cause: error });
  }
};

const readFolder = async (folder: SubagentFolder) =>
  Promise.all(
    (await entriesOf(folder.path))
      .filter((entry) => entry.endsWith('.md') && !entry.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
      .map((entry) => readRow(folder, entry.slice(0, -3))),
  );

/** Two folders that are one on disk, like a profile folder linked to Pi's, list once, as the upper. */
export const distinctFolders = async <F extends { path: string }>(folders: F[]) => {
  const upper = new Map<string, F>();

  for (const folder of folders)
    upper.set(await realpath(folder.path).catch(() => folder.path), folder);

  return folders.filter((folder) => [...upper.values()].includes(folder));
};

type Ranked = { replaced?: true; replaces?: true };

/**
 * Folders come lowest first, each file in the order its folder's walk found it, so the last file
 * holding a name is the one conversations get.
 */
export const withPrecedence = <F extends { name: string } & Ranked>(rows: F[][]) => {
  const files = rows.flat();
  const winner = new Map(files.map((file, at) => [file.name, at]));

  return files.map((file, at): F => {
    if (winner.get(file.name) !== at) return { ...file, replaced: true };

    return files.slice(0, at).some((it) => it.name === file.name)
      ? { ...file, replaces: true }
      : file;
  });
};

type Place = { project?: string; folder: SubagentFolderKind; name: string };

type SubagentFileSources = {
  settings: () => Promise<Pick<SettingsValues, 'agentsRoot'>>;
  /** The `agents` folder in Visor's profile. */
  profileAgents: string;
  /** The owner's project folders, the only ones a project's definitions are edited in. */
  projects: () => Promise<string[]>;
};

export const taken = async (directory: string, name: string, except?: string) =>
  (await entriesOf(directory)).some(
    (entry) => entry.toLowerCase() === `${name}.md`.toLowerCase() && entry !== `${except ?? ''}.md`,
  );

const requireValid = (name: string, text: string) => {
  const checked = checkSubagent(name, text);

  if ('error' in checked) throw new RequestError('invalid-request', checked.error);
};

/** A file that's there, and a definition: never a link that leads a save to some other file. */
export const requireFile = async (path: string, name: string) => {
  if (!(await lstat(path).catch(() => undefined)))
    throw new RequestError('not-found', `${name}.md isn't in that folder any more.`);

  if (extname(await realpath(path).catch(() => path)) !== '.md')
    throw new RequestError('invalid-request', NOT_MARKDOWN);
};

/**
 * The owner's subagent definitions, as Settings lists and edits them: the two global folders and,
 * for one of their projects, its two. A save writes through a link; a rename or delete acts on the
 * link itself and leaves what it points to.
 */
export const createSubagentFiles = ({ settings, profileAgents, projects }: SubagentFileSources) => {
  const foldersFor = async (project?: string) => {
    if (project) requireProject(await projects(), project);

    return agentFolders({ agentsRoot: (await settings()).agentsRoot, profileAgents }, project);
  };

  // Its folder among the project's, or the global ones without a project, never a path it sent.
  const locate = async ({ project, folder, name }: Place) => {
    const scope = project ? 'project' : 'global';

    const found = (await foldersFor(project)).find(
      (it) => it.scope === scope && it.folder === folder,
    );

    if (!found) throw new RequestError('invalid-request', REQUEST_ERROR);

    return { folder: found, path: join(found.path, `${name}.md`) };
  };

  return {
    list: async (project?: string): Promise<SubagentFiles> => {
      const folders = await distinctFolders(await foldersFor(project));

      return { folders, files: withPrecedence(await Promise.all(folders.map(readFolder))) };
    },
    save: async (input: Place & { text: string }) => {
      const { folder, path } = await locate(input);

      requireValid(input.name, input.text);
      await requireFile(path, input.name);
      await writeFile(path, input.text);

      return readRow(folder, input.name);
    },
    create: async (input: Place & { text: string }) => {
      const { folder, path } = await locate(input);

      requireValid(input.name, input.text);
      await mkdir(folder.path, { recursive: true });

      if (await taken(folder.path, input.name))
        throw new RequestError('invalid-request', `${input.name} is already in that folder.`);

      await writeFile(path, input.text, { flag: 'wx' });

      return readRow(folder, input.name);
    },
    rename: async (input: Place & { to: string }) => {
      const { folder, path } = await locate(input);

      await requireFile(path, input.name);

      if (await taken(folder.path, input.to, input.name))
        throw new RequestError('invalid-request', `${input.to} is already in that folder.`);

      await rename(path, join(folder.path, `${input.to}.md`));

      return readRow(folder, input.to);
    },
    remove: async (input: Place) => {
      const { path } = await locate(input);

      await requireFile(path, input.name);
      await unlink(path);
    },
  };
};

export type SubagentFileActions = ReturnType<typeof createSubagentFiles>;
