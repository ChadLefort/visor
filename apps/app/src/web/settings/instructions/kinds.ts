import type { QueryClient } from '@tanstack/react-query';
import type { CouncilFile, CouncilLook } from '@visor/shared/council-files';
import type { SubagentFile, SubagentFolderKind, SubagentLook } from '@visor/shared/subagent-files';
import { call } from '@visor/ui/api';

import {
  councilFileId,
  councilFilesApi,
  refreshCouncils,
  refreshSubagents,
  subagentFileId,
  subagentFilesApi,
} from './data';

/** What a subagent's file and a council's share, as the list and the editor show them. */
export type DefinitionFile = Pick<
  SubagentFile,
  | 'scope'
  | 'folder'
  | 'name'
  | 'path'
  | 'target'
  | 'writable'
  | 'text'
  | 'error'
  | 'replaced'
  | 'replaces'
>;

/** How Settings reads and changes one kind of definition file, and what it says about one. */
export type DefinitionKind<F extends DefinitionFile & { look?: L }, L> = {
  noun: 'subagent' | 'council';
  /** After a mistake: what it stops until it's fixed. */
  broken: string;
  /** When Visor reads the text without a mistake. */
  readable: string;
  placeholder: string;
  /** Under the name, when renaming. */
  renameNote: string;
  /** Where each of its folders is, as its rows say. */
  folderLabels: Record<DefinitionFile['scope'], Record<SubagentFolderKind, string>>;
  /** Names the file to the page's `file` search param. */
  fileId: (file: F) => string;
  check: (
    name: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<{ look: L } | { error: string }>;
  /** A new file in Visor's folder, from a template. */
  create: (project: string | undefined, name: string) => Promise<F>;
  save: (file: F, project: string | undefined, text: string) => Promise<F>;
  rename: (file: F, project: string | undefined, to: string) => Promise<F>;
  remove: (file: F, project: string | undefined) => Promise<unknown>;
  refresh: (client: QueryClient) => Promise<unknown>;
};

/** Turned off in its front matter, which its row and its editor both say. */
export const subagentOff = (look: SubagentLook | undefined) => Boolean(look && !look.enabled);

const subagents = subagentFilesApi['subagent-files'];

const subagentTemplate = (name: string) =>
  `---\ndescription: What ${name} is for, so agents know when to start it.\n---\n\nHow ${name} should work.\n`;

export const SUBAGENT_KIND: DefinitionKind<SubagentFile, SubagentLook> = {
  noun: 'subagent',
  broken: "No subagent from this folder loads until it's fixed.",
  readable: 'Visor can read this definition.',
  placeholder: "Front matter between --- lines, then the subagent's prompt.",
  renameNote: 'Conversations mention it by this name.',
  folderLabels: {
    global: { visor: 'Profile folder', pi: 'Agents directory' },
    project: { visor: '.visor/agents', pi: '.pi/agents' },
  },
  fileId: subagentFileId,
  check: (name, text, signal) =>
    call(subagents.check.$post({ json: { name, text } }, { init: { signal } })),
  create: (project, name) =>
    call(
      subagents.create.$post({
        json: { project, folder: 'visor', name, text: subagentTemplate(name) },
      }),
    ),
  save: (file, project, text) =>
    call(subagents.$post({ json: { project, folder: file.folder, name: file.name, text } })),
  rename: (file, project, to) =>
    call(subagents.rename.$post({ json: { project, folder: file.folder, name: file.name, to } })),
  remove: (file, project) =>
    call(subagents.remove.$post({ json: { project, folder: file.folder, name: file.name } })),
  refresh: refreshSubagents,
};

const councils = councilFilesApi['council-files'];

export const COUNCIL_KIND: DefinitionKind<CouncilFile, CouncilLook> = {
  noun: 'council',
  broken: "Conversations can't start it until it's fixed.",
  readable: 'Visor can read this council.',
  placeholder: 'Front matter with a bestOfN block between --- lines, then the shared task.',
  renameNote: 'Conversations mention it as @council: and this name.',
  folderLabels: {
    global: { visor: 'Profile folder', pi: 'Pi prompts' },
    project: { visor: '.visor/councils', pi: '.pi/prompts' },
  },
  fileId: councilFileId,
  check: (name, text, signal) =>
    call(councils.check.$post({ json: { name, text } }, { init: { signal } })),
  create: (project, name) => call(councils.create.$post({ json: { project, name } })),
  save: (file, project, text) =>
    call(councils.$post({ json: { project, folder: file.folder, file: file.file, text } })),
  rename: (file, project, to) =>
    call(councils.rename.$post({ json: { project, folder: file.folder, file: file.file, to } })),
  remove: (file, project) =>
    call(councils.remove.$post({ json: { project, folder: file.folder, file: file.file } })),
  refresh: refreshCouncils,
};
