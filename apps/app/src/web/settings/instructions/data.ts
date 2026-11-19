import { type QueryClient, queryOptions } from '@tanstack/react-query';
import type { CouncilFile } from '@visor/shared/council-files';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile, SubagentFolderKind } from '@visor/shared/subagent-files';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type {
  CouncilFilesApp,
  InstructionsApp,
  ProjectInstructionsApp,
  SubagentFilesApp,
} from '@/server/instructions/route';
import { AGENT_DEFINITIONS_KEY } from '@/web/conversation/mentions/agent-definitions';
import { COUNCILS_KEY } from '@/web/council/council-api';

export const instructionsApi = hc<InstructionsApp>('/api');

export const projectInstructionsApi = hc<ProjectInstructionsApp>('/api');

export const subagentFilesApi = hc<SubagentFilesApp>('/api');

export const councilFilesApi = hc<CouncilFilesApp>('/api');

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

/** The councils every project gets, or the ones one project adds. */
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

/** After a council file changes: every project's list, and the `@` menu's councils. */
export const refreshCouncils = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: [...INSTRUCTIONS_KEY, 'councils'] }),
    client.invalidateQueries({ queryKey: COUNCILS_KEY }),
  ]);

/** What's open in the editor, as the page's `file` search param names it. */
export const subagentFileId = (file: Pick<SubagentFile, 'folder' | 'name'>) =>
  `${file.folder}/${file.name}`;

/** A council's, which never reads as a subagent's: those start with their folder. */
export const councilFileId = (file: Pick<CouncilFile, 'folder' | 'file'>) =>
  `council/${file.folder}/${file.file}`;

type FolderLabels = Record<SubagentFile['scope'], Record<SubagentFolderKind, string>>;

export const FOLDER_LABELS: FolderLabels = {
  global: { visor: 'Profile folder', pi: 'Agents directory' },
  project: { visor: '.visor/agents', pi: '.pi/agents' },
};

export const COUNCIL_FOLDER_LABELS: FolderLabels = {
  global: { visor: 'Profile folder', pi: 'Pi prompts' },
  project: { visor: '.visor/councils', pi: '.pi/prompts' },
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
