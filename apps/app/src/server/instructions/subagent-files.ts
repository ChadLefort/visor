import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  SubagentCheckSchema,
  SubagentCreateSchema,
  SubagentRemoveSchema,
  SubagentRenameSchema,
  SubagentSaveSchema,
} from '@visor/shared/agents/subagent-files';
import type {
  SubagentCheck,
  SubagentDirectory,
  SubagentDirectoryKind,
  SubagentFile,
  SubagentFiles,
} from '@visor/shared/agents/subagent-files';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { modelReference } from '@visor/shared/types';

import { requireProject } from '~/server/repositories/repositories';
import { agentDirectories, parseAgentDefinition } from '~/server/workflow/subagents/agent-catalog';

import {
  checkSize,
  createFile,
  distinctDirectories,
  entriesOf,
  readContent,
  renameFile,
  requireFile,
  requireReadable,
  withPrecedence,
} from './definition-files';
import { linkTarget } from './instructions';

const REQUEST_ERROR = 'Name a subagent, its directory and its text, up to 64 KB.';

export const parseSubagentSave = (input: unknown) =>
  parseRequest(SubagentSaveSchema, input, REQUEST_ERROR);

export const parseSubagentCreate = (input: unknown) => parseRequest(SubagentCreateSchema, input);

export const parseSubagentRename = (input: unknown) => parseRequest(SubagentRenameSchema, input);

export const parseSubagentRemove = (input: unknown) =>
  parseRequest(SubagentRemoveSchema, input, REQUEST_ERROR);

export const parseSubagentCheck = (input: unknown) =>
  parseRequest(SubagentCheckSchema, input, REQUEST_ERROR);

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

const readRow = async (directory: SubagentDirectory, name: string): Promise<SubagentFile> => {
  const path = join(directory.path, `${name}.md`);
  const target = await linkTarget(path);

  return {
    scope: directory.scope,
    folder: directory.folder,
    name,
    path,
    ...(target ? { target } : {}),
    ...(await readContent(path, (text) => checkSubagent(name, text))),
  };
};

const readDirectory = async (directory: SubagentDirectory) =>
  Promise.all(
    (await entriesOf(directory.path))
      .filter((entry) => entry.endsWith('.md') && !entry.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
      .map((entry) => readRow(directory, entry.slice(0, -3))),
  );

type Place = { project?: string; folder: SubagentDirectoryKind; name: string };

type SubagentFileSources = {
  settings: () => Promise<Pick<SettingsValues, 'agentsRoot'>>;
  profileAgents: string;
  projects: () => Promise<string[]>;
};

const requireValid = (name: string, text: string) => requireReadable(checkSubagent(name, text));

// oxlint-disable-next-line visor/comments
/**
 * The owner's subagent definitions, as Settings lists and edits them: the two global directories and,
 * for one of their projects, its two. A save writes through a link; a rename or delete acts on the
 * link itself and leaves what it points to.
 */
export const createSubagentFiles = ({ settings, profileAgents, projects }: SubagentFileSources) => {
  const directoriesFor = async (project?: string) => {
    if (project) requireProject(await projects(), project);

    return agentDirectories({ agentsRoot: (await settings()).agentsRoot, profileAgents }, project);
  };

  // oxlint-disable-next-line visor/comments
  // Its directory among the project's, or the global ones without a project, never a path it sent.
  const locate = async ({ project, folder: directory, name }: Place) => {
    const scope = project ? 'project' : 'global';

    const found = (await directoriesFor(project)).find(
      (it) => it.scope === scope && it.folder === directory,
    );

    if (!found) throw new RequestError('invalid-request', REQUEST_ERROR);

    return { folder: found, path: join(found.path, `${name}.md`) };
  };

  return {
    list: async (project?: string): Promise<SubagentFiles> => {
      const directories = await distinctDirectories(await directoriesFor(project));

      return {
        folders: directories,
        files: withPrecedence(await Promise.all(directories.map(readDirectory))),
      };
    },
    save: async (input: Place & { text: string }) => {
      const { folder: directory, path } = await locate(input);

      requireValid(input.name, input.text);
      await requireFile(path, input.name);
      await writeFile(path, input.text);

      return readRow(directory, input.name);
    },
    create: async (input: Place & { text: string }) => {
      const { folder: directory } = await locate(input);

      requireValid(input.name, input.text);
      await createFile(directory.path, input.name, input.text);

      return readRow(directory, input.name);
    },
    rename: async (input: Place & { to: string }) => {
      const { folder: directory, path } = await locate(input);

      await requireFile(path, input.name);
      await renameFile(path, input.to);

      return readRow(directory, input.to);
    },
    remove: async (input: Place) => {
      const { path } = await locate(input);

      await requireFile(path, input.name);
      await unlink(path);
    },
  };
};

export type SubagentFileActions = ReturnType<typeof createSubagentFiles>;
