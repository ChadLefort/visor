import * as z from 'zod/mini';

import { FolderSchema } from './projects';

export const RepositoryFolderQuerySchema = z.object({ folder: FolderSchema });

export type FoundRepository = { path: string; name: string };

export const WorktreesQuerySchema = z.object({
  path: z.string().check(z.minLength(1), z.maxLength(4096)),
});

export const WorktreeSchema = z.object({
  path: z.string(),
  branch: z.string(),
  ticket: z.optional(z.string()),
  usedAt: z.optional(z.string()),
});

export type Worktree = z.infer<typeof WorktreeSchema>;
