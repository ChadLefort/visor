import { queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { CouncilFile } from '@visor/shared/agents/council-files';
import type { InstructionsFile } from '@visor/shared/agents/instructions';
import type { SubagentFile } from '@visor/shared/agents/subagent-files';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type {
  CouncilFilesApp,
  InstructionsApp,
  ProjectInstructionsApp,
  SubagentFilesApp,
} from '~/server/instructions/route';
import { AGENT_DEFINITIONS_KEY } from '~/web/conversation/mentions/agent-definitions';
import { COUNCILS_KEY } from '~/web/council/council-api';

export const instructionsApi = hc<InstructionsApp>('/api');

export const projectInstructionsApi = hc<ProjectInstructionsApp>('/api');

export const subagentFilesApi = hc<SubagentFilesApp>('/api');

export const councilFilesApi = hc<CouncilFilesApp>('/api');

const INSTRUCTIONS_KEY = ['instructions'] as const;

export const definitionCheckKey = (noun: string, name: string, text: string | undefined) =>
  [...INSTRUCTIONS_KEY, 'check', noun, name, text] as const;

export const instructionsOptions = (project?: string) =>
  queryOptions({
    queryKey: [...INSTRUCTIONS_KEY, 'files', project ?? null],
    queryFn: async ({ signal }): Promise<InstructionsFile[]> =>
      project
        ? [
            await call(
              projectInstructionsApi['project-instructions'].$get(
                { query: { project } },
                { init: { signal } },
              ),
            ),
          ]
        : call(instructionsApi.instructions.$get(undefined, { init: { signal } })),
  });

export const subagentFilesOptions = (project?: string) =>
  queryOptions({
    queryKey: [...INSTRUCTIONS_KEY, 'subagents', project ?? null],
    meta: { settings: ['agentsRoot'] },
    queryFn: ({ signal }) =>
      call(
        subagentFilesApi['subagent-files'].$get(
          { query: project ? { project } : {} },
          { init: { signal } },
        ),
      ),
  });

/**
 * After a definition changes: which one wins can change in every project's list, and the `@` menu
 * offers what's there now.
 */
export const refreshSubagents = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: [...INSTRUCTIONS_KEY, 'subagents'] }),
    client.invalidateQueries({ queryKey: AGENT_DEFINITIONS_KEY }),
  ]);

export const councilFilesOptions = (project?: string) =>
  queryOptions({
    queryKey: [...INSTRUCTIONS_KEY, 'councils', project ?? null],
    queryFn: ({ signal }) =>
      call(
        councilFilesApi['council-files'].$get(
          { query: project ? { project } : {} },
          { init: { signal } },
        ),
      ),
  });

export const refreshCouncils = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: [...INSTRUCTIONS_KEY, 'councils'] }),
    client.invalidateQueries({ queryKey: COUNCILS_KEY }),
  ]);

export const subagentFileId = (file: Pick<SubagentFile, 'folder' | 'name'>) =>
  `${file.folder}/${file.name}`;

export const councilFileId = (file: Pick<CouncilFile, 'folder' | 'file'>) =>
  `council/${file.folder}/${file.file}`;

export const LIST_COUNTS = {
  files: 'instructions:files',
  subagents: 'instructions:subagents',
  councils: 'instructions:councils',
} as const;

export const locationHeights = (name: string, project: string | undefined) =>
  `settings:instructions:${project ? 'project' : name}`;

export const EDITOR_PLACE = 'instructions';

export const draftKey = (project: string | undefined, file: string) => `${project ?? ''}\n${file}`;

export const draftProject = (key: string) => key.slice(0, key.indexOf('\n'));
