import * as z from 'zod/mini';

import { WorkflowIdSchema } from './workflow-config';

export const PROJECT_COLORS = [
  'default',
  'teal',
  'blue',
  'yellow',
  'red',
  'green',
  'orange',
  'purple',
  'cyan',
] as const;

export const PROJECT_ICONS = ['auto', 'folder', 'code', 'globe', 'terminal', 'book'] as const;

export const ProjectColorSchema = z.enum(PROJECT_COLORS);

export const ProjectIconSchema = z.enum(PROJECT_ICONS);

const control = (character: string) => {
  const code = character.charCodeAt(0);

  return code < 32 || code === 127;
};

export const ProjectNameSchema = z.string().check(
  z.refine((value) => !Array.from(value).some(control)),
  z.trim(),
  z.minLength(1),
  z.maxLength(100),
);

export const ProjectMetadataSchema = z.object({
  name: ProjectNameSchema,
  color: ProjectColorSchema,
  icon: ProjectIconSchema,
});

export type ProjectMetadata = z.infer<typeof ProjectMetadataSchema>;

const FolderSchema = z.string().check(z.minLength(1), z.maxLength(4096));

/**
 * Where a project's worktrees go unless it names a folder of its own: beside it, as the `visor`
 * CLI puts them.
 */
export const defaultWorktreeFolder = (project: string) => `${project}.worktrees`;

/** A project's own worktree folder, in place of the default beside it. */
export const WorktreeFolderSchema = FolderSchema.check(
  z.startsWith('/', 'Give the worktree folder as a full path.'),
  z.refine((value) => !Array.from(value).some(control), 'Give the worktree folder as a full path.'),
);

export const EditProjectSchema = z.strictObject({
  path: z.string(),
  ...ProjectMetadataSchema.shape,
  worktreeFolder: z.optional(WorktreeFolderSchema),
  /** The workflow its chats and Board tasks follow; unset is the default. */
  workflow: z.optional(WorkflowIdSchema),
});

export type EditProjectDto = z.infer<typeof EditProjectSchema>;

/** Adding or removing a project names only its folder. */
export const ProjectPathSchema = z.strictObject({ path: z.string() });

/** How many repositories one add takes; a folder scan may offer more, to add in turns. */
export const MAX_PROJECTS_AT_ONCE = 200;

/** The repositories a folder scan offered, added together. */
export const ProjectPathsSchema = z.strictObject({
  paths: z.array(FolderSchema).check(z.minLength(1), z.maxLength(MAX_PROJECTS_AT_ONCE)),
});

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
