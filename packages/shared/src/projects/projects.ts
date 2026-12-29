import * as z from 'zod/mini';

import { MemoryBudgetSchema } from '../agents/memory';
import { VmFolderSchema } from '../vms/vm-protocol';
import { WorkflowIdSchema } from '../workflow/workflow-config';
import { ProjectFilePathsSchema } from './project-files';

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

export const PROJECT_ICON_LABELS: Record<(typeof PROJECT_ICONS)[number], string> = {
  auto: 'Favicon',
  folder: 'Directory',
  code: 'Code',
  globe: 'Globe',
  terminal: 'Terminal',
  book: 'Book',
};

export const MAX_PROJECT_NAME = 100;

export const ProjectColorSchema = z.enum(PROJECT_COLORS);

export type ProjectColor = z.infer<typeof ProjectColorSchema>;

export const ProjectIconSchema = z.enum(PROJECT_ICONS);

const control = (character: string) => {
  const code = character.charCodeAt(0);

  return code < 32 || code === 127;
};

export const ProjectNameSchema = z.string().check(
  z.refine(
    (value) => !Array.from(value).some(control),
    'Leave control characters out of the name.',
  ),
  z.trim(),
  z.minLength(1, 'Enter a display name.'),
  z.maxLength(MAX_PROJECT_NAME),
);

export const ProjectMetadataSchema = z.object({
  name: ProjectNameSchema,
  color: ProjectColorSchema,
  icon: ProjectIconSchema,
});

export type ProjectMetadata = z.infer<typeof ProjectMetadataSchema>;

export const MAX_DIRECTORY = 4096;

export const DirectorySchema = z.string().check(z.minLength(1), z.maxLength(MAX_DIRECTORY));

export const defaultWorktreeDirectory = (project: string) => `${project}.worktrees`;

export const WorktreeDirectorySchema = DirectorySchema.check(
  z.startsWith('/', 'Give the worktree directory as a full path.'),
  z.refine(
    (value) => !Array.from(value).some(control),
    'Give the worktree directory as a full path.',
  ),
);

// oxlint-disable-next-line visor/comments -- installed iPhone and Mac apps read null as no VM
/** Null is this computer. Without a value, the owner hasn't been asked yet. */
const ProjectVmSchema = z.optional(z.nullable(VmFolderSchema.shape.folder));

export const EditProjectSchema = z.strictObject({
  path: z.string(),
  ...ProjectMetadataSchema.shape,
  worktreeFolder: z.optional(WorktreeDirectorySchema),
  workflow: z.optional(WorkflowIdSchema),
  memoryBudget: z.optional(MemoryBudgetSchema),
  // oxlint-disable-next-line visor/comments -- installed iPhone apps send this without `vm`
  // Null runs the project on this computer. Left out, it keeps what it has.
  vm: ProjectVmSchema,
});

export type EditProjectDto = z.infer<typeof EditProjectSchema>;

export const ProjectPathSchema = z.strictObject({ path: z.string() });

export const ProjectSetupSchema = z.strictObject({
  path: z.string(),
  vm: ProjectVmSchema,
  files: z.optional(ProjectFilePathsSchema),
});

export type ProjectSetup = z.infer<typeof ProjectSetupSchema>;

export const MAX_PROJECTS_AT_ONCE = 200;

export const ProjectPathsSchema = z.strictObject({
  paths: z.array(DirectorySchema).check(z.minLength(1), z.maxLength(MAX_PROJECTS_AT_ONCE)),
  inVm: z.optional(z.boolean()),
});

export const ProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  color: z.optional(ProjectColorSchema),
  icon: z.optional(ProjectIconSchema),
  iconVersion: z.optional(z.string()),
  worktreeFolder: z.optional(z.string()),
  workflow: z.optional(z.string()),
  memoryBudget: z.optional(z.number()),
  worktreeFolderRefused: z.optional(z.string()),
  vm: ProjectVmSchema,
  filesPicked: z.optional(z.boolean()),
});

export type Project = z.infer<typeof ProjectSchema>;

export const RefusedProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  reason: z.string(),
});

export type RefusedProject = z.infer<typeof RefusedProjectSchema>;
