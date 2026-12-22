import { WorktreeSchema } from '@visor/shared/projects/repositories';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const WorktreesSchema = z.array(WorktreeSchema);

export const useWorktrees = (project?: string) =>
  useRead({
    name: 'worktrees',
    path: `/api/repositories/worktrees?${new URLSearchParams({ path: project ?? '' })}`,
    schema: WorktreesSchema,
    wanted: project !== undefined,
  });
