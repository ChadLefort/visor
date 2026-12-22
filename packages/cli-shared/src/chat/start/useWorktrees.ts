import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { WorktreeSchema } from '@visor/shared/projects/repositories';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const WorktreesSchema = z.array(WorktreeSchema);

export const useWorktrees = (project?: string) =>
  useRead({
    path: withQuery(API_PATHS.worktrees, { path: project }),
    schema: WorktreesSchema,
    wanted: project !== undefined,
  });
