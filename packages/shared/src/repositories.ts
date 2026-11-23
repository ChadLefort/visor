import * as z from 'zod/mini';

import { FolderSchema } from './projects';

/** A folder to look for repositories in, directly inside it. */
export const RepositoryFolderQuerySchema = z.object({ folder: FolderSchema });

/** A repository a folder scan found. */
export type FoundRepository = { path: string; name: string };

/** The repository whose worktrees a new chat can start in. */
export const WorktreesQuerySchema = z.object({
  path: z.string().check(z.minLength(1), z.maxLength(4096)),
});

/** A repository's worktree: its branch, the Jira ticket the branch names, and when it was last used. */
export const WorktreeSchema = z.object({
  path: z.string(),
  branch: z.string(),
  ticket: z.optional(z.string()),
  usedAt: z.optional(z.string()),
});

export type Worktree = z.infer<typeof WorktreeSchema>;
