import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';

import { exists } from '../files';
import { workspaceFiles } from '../workspace-files';

export const savedMode = async (
  workspace: string,
): Promise<Exclude<WorkspaceRuntime, 'host'> | undefined> => {
  const files = await workspaceFiles(workspace);

  if (await exists(files.container)) return 'container';

  if (await exists(files.vm)) return 'vm';

  return undefined;
};
