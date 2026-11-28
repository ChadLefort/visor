import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import {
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

import { requireProject } from '~/server/repositories/repositories';
import { agentFolders, parseAgentDefinition } from '~/server/workflow/subagents/agent-catalog';

import {
  checkSize,
  createFile,
  distinctFolders,
  entriesOf,
  readContent,
  renameFile,
  requireFile,
  requireReadable,
  withPrecedence,
} from './definition-files';
import { linkTarget } from './instructions';

const REQUEST_ERROR = 'Name a subagent, its folder and its text, up to 64 KB.';

export const parseSubagentSave = (input: unknown) =>
  parseRequest(SubagentSaveSchema, input, REQUEST_ERROR);

export const parseSubagentCreate = (input: unknown) => parseRequest(SubagentCreateSchema, input);

export const parseSubagentRename = (input: unknown) => parseRequest(SubagentRenameSchema, input);

export const parseSubagentRemove = (input: unknown) =>
  parseRequest(SubagentRemoveSchema, input, REQUEST_ERROR);

export const parseSubagentCheck = (input: unknown) =>
  parseRequest(SubagentCheckSchema, input, REQUEST_ERROR);

/** What Visor reads from a definition's text, the way the catalog reads the file. */
export const checkSubagent = (name: string, text: string): SubagentCheck =>
  checkSize(text, () => {
    try {
      const { description, color, icon, model, thinking, enabled } = parseAgentDefinition(
        name,
        text,
      );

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
  });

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

const readFolder = async (folder: SubagentFolder) =>
  Promise.all(
    (await entriesOf(folder.path))
      .filter((entry) => entry.endsWith('.md') && !entry.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
      .map((entry) => readRow(folder, entry.slice(0, -3))),
  );

type Place = { project?: string; folder: SubagentFolderKind; name: string };

type SubagentFileSources = {
  settings: () => Promise<Pick<SettingsValues, 'agentsRoot'>>;
  /** The `agents` folder in Visor's profile. */
  profileAgents: string;
  /** The owner's project folders, the only ones a project's definitions are edited in. */
  projects: () => Promise<string[]>;
};

const requireValid = (name: string, text: string) => requireReadable(checkSubagent(name, text));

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
      const { folder } = await locate(input);

      requireValid(input.name, input.text);
      await createFile(folder.path, input.name, input.text);

      return readRow(folder, input.name);
    },
    rename: async (input: Place & { to: string }) => {
      const { folder, path } = await locate(input);

      await requireFile(path, input.name);
      await renameFile(path, input.to);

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
