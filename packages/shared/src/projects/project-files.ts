import * as z from 'zod/mini';

import { VmFolderSchema } from '../vms/vm-protocol';

export const MOST_PROJECT_FILES = 500;

const staysInside = (path: string) =>
  !/[\0\\]/.test(path) &&
  path.split('/').every((name) => name !== '' && name !== '.' && name !== '..') &&
  !path.split('/').some((name) => name.toLowerCase() === '.git');

export const ProjectFilePathSchema = z
  .string()
  .check(z.maxLength(1000), z.refine(staysInside, 'Choose files inside the project.'));

export const ProjectFilePathsSchema = z
  .array(ProjectFilePathSchema)
  .check(z.maxLength(MOST_PROJECT_FILES, `Choose up to ${MOST_PROJECT_FILES} files.`));

export const FileInVmSchema = z.object({
  path: ProjectFilePathSchema,
  worktree: z.optional(z.string().check(z.maxLength(250), z.regex(/^[\w.-]+$/))),
});

export type FileInVm = z.infer<typeof FileInVmSchema>;

export const ProjectFileListSchema = z.object({
  files: z.array(z.object({ path: z.string(), picked: z.boolean() })),
  more: z.optional(z.literal(true)),
});

export type ProjectFileList = z.infer<typeof ProjectFileListSchema>;

export const FilesInVmSchema = z.object({ kept: z.array(FileInVmSchema) });

export type FilesInVm = z.infer<typeof FilesInVmSchema>;

export type BothVersions = { mine: string; theirs: string };

const PRODUCTION = /^(?:pre)?prod(?:uction)?\d*$|^prd\d*$|^live\d*$/;

const wordsOf = (path: string) =>
  path
    .replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/);

export const namesProduction = (path: string) =>
  wordsOf(path).some((word) => PRODUCTION.test(word));

export const VmProjectSchema = z.object({ ...VmFolderSchema.shape, project: z.string() });

export type VmProject = z.infer<typeof VmProjectSchema>;
