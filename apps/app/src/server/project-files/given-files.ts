import {
  FileInVmSchema,
  MOST_PROJECT_FILES,
  ProjectFilePathSchema,
  ProjectFilePathsSchema,
} from '@visor/shared/projects/project-files';
import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments -- base64 adds a third, and the VM's Visor reads 16 MiB in one request
/** What the files of one project may weigh together. */
export const MOST_BYTES = 10 * 1024 * 1024;

export const MOST_KEPT = 1000;

const ContentsSchema = z.base64().check(z.maxLength(Math.ceil(MOST_BYTES / 3) * 4));

export const GivenProjectFilesSchema = z.object({
  project: z.string().check(z.startsWith('/'), z.maxLength(4096)),
  files: z
    .array(
      z.object({
        path: ProjectFilePathSchema,
        contents: ContentsSchema,
        executable: z.optional(z.literal(true)),
      }),
    )
    .check(z.maxLength(MOST_PROJECT_FILES)),
  unsent: z.optional(ProjectFilePathsSchema),
  wants: z.optional(FileInVmSchema),
  replaces: z.optional(FileInVmSchema),
});

export type GivenProjectFiles = z.infer<typeof GivenProjectFilesSchema>;

export const TakenProjectFilesSchema = z.object({
  kept: z.array(FileInVmSchema).check(z.maxLength(MOST_KEPT)),
  wanted: z.optional(ContentsSchema),
});

export type TakenProjectFiles = z.infer<typeof TakenProjectFilesSchema>;
