import { type QueryClient, queryOptions } from '@tanstack/react-query';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile, SubagentFolderKind } from '@visor/shared/subagent-files';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type {
  InstructionsApp,
  ProjectInstructionsApp,
  SubagentFilesApp,
} from '@/server/instructions/route';
import { AGENT_DEFINITIONS_KEY } from '@/web/conversation/mentions/agent-definitions';

export const instructionsApi = hc<InstructionsApp>('/api');

export const projectInstructionsApi = hc<ProjectInstructionsApp>('/api');

export const subagentFilesApi = hc<SubagentFilesApp>('/api');

const INSTRUCTIONS_KEY = ['instructions'] as const;

/** The AGENTS.md every project gets, or one project's own. */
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

/** The definitions conversations get, in every project or in one. */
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

/** What's open in the editor, as the page's `file` search param names it. */
export const subagentFileId = (file: Pick<SubagentFile, 'folder' | 'name'>) =>
  `${file.folder}/${file.name}`;

export const FOLDER_LABELS: Record<SubagentFile['scope'], Record<SubagentFolderKind, string>> = {
  global: { visor: 'Profile folder', pi: 'Agents directory' },
  project: { visor: '.visor/agents', pi: '.pi/agents' },
};

/** Where a file's location keeps its height, for its bones: every project's own files share one. */
export const locationHeights = (name: string, project: string | undefined) =>
  `settings:instructions:${project ? 'project' : name}`;

/** Every file opened on this page shares the height its editor is dragged to. */
export const EDITOR_PLACE = 'instructions';

/** A draft's key: unsaved text is kept per file, in each project, while the page is open. */
export const draftKey = (project: string | undefined, file: string) => `${project ?? ''}\n${file}`;

/** The project a draft's key names, or none for a file every project gets. */
export const draftProject = (key: string) => key.slice(0, key.indexOf('\n'));
