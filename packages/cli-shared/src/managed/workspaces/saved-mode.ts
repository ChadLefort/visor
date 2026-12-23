import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';

import { exists } from '../files';
import { workspaceFiles } from '../workspace-files';

export const savedMode = async (
  workspace: string,
): Promise<Exclude<WorkspaceRuntime, 'host'> | undefined> =>
  (await exists((await workspaceFiles(workspace)).vm)) ? 'vm' : undefined;
