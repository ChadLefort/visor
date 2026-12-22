import type { QueryClient } from '@tanstack/react-query';
import type { CouncilFile, CouncilLook } from '@visor/shared/agents/council-files';
import { DEFINITION_WORDS } from '@visor/shared/agents/definition-words';
import type { DefinitionWords } from '@visor/shared/agents/definition-words';
import type { SubagentFile, SubagentLook } from '@visor/shared/agents/subagent-files';
import { call } from '@visor/ui/api';

import {
  councilFileId,
  councilFilesApi,
  refreshCouncils,
  refreshSubagents,
  subagentFileId,
  subagentFilesApi,
} from './data';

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

export type DefinitionKind<F extends DefinitionFile & { look?: L }, L> = DefinitionWords & {
  noun: 'subagent' | 'council';
  fileId: (file: F) => string;
  check: (
    name: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<{ look: L } | { error: string }>;
  create: (project: string | undefined, name: string) => Promise<F>;
  save: (file: F, project: string | undefined, text: string) => Promise<F>;
  rename: (file: F, project: string | undefined, to: string) => Promise<F>;
  remove: (file: F, project: string | undefined) => Promise<unknown>;
  refresh: (client: QueryClient) => Promise<unknown>;
};

export const subagentOff = (look: SubagentLook | undefined) => Boolean(look && !look.enabled);

const subagents = subagentFilesApi['subagent-files'];

const subagentTemplate = (name: string) =>
  `---\ndescription: What ${name} is for, so agents know when to start it.\n---\n\nHow ${name} should work.\n`;

export const SUBAGENT_KIND: DefinitionKind<SubagentFile, SubagentLook> = {
  ...DEFINITION_WORDS.subagent,
  noun: 'subagent',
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
  ...DEFINITION_WORDS.council,
  noun: 'council',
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
