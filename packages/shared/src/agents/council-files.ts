import * as z from 'zod/mini';

import { COUNCIL_SOURCES } from './council';
import type { CouncilLineup } from './council';
import {
  DefinitionTextSchema,
  NewDefinitionNameSchema,
  ProjectPathSchema,
} from './definition-files';
import type { SubagentDirectory, SubagentFile } from './subagent-files';

// oxlint-disable-next-line visor/comments
/**
 * A council file by where it is in its directory, without `.md`: `co/co-review` for one Pi keeps in a
 * subdirectory. Never a path out of the directory; the server finds it among the directory's councils.
 */
const FileSchema = z
  .string()
  .check(
    z.minLength(1),
    z.maxLength(400),
    z.regex(/^(?:[^./\\\0][^/\\\0]*\/)*[^./\\\0][^/\\\0]*$/u),
  );

const place = {
  project: z.optional(ProjectPathSchema),
  folder: z.enum(COUNCIL_SOURCES),
  file: FileSchema,
};

export const CouncilSaveSchema = z.strictObject({ ...place, text: DefinitionTextSchema });

export const CouncilCreateSchema = z.strictObject({
  project: z.optional(ProjectPathSchema),
  name: NewDefinitionNameSchema,
});

export const CouncilRenameSchema = z.strictObject({ ...place, to: NewDefinitionNameSchema });

export const CouncilRemoveSchema = z.strictObject(place);

export const CouncilCheckSchema = z.strictObject({
  name: z.string().check(z.minLength(1), z.maxLength(200)),
  text: DefinitionTextSchema,
});

export type CouncilLook = { description?: string; lineup: CouncilLineup };

export type CouncilCheck = { look: CouncilLook } | { error: string };

export type CouncilFile = Pick<
  SubagentFile,
  'scope' | 'folder' | 'name' | 'path' | 'target' | 'writable' | 'text' | 'replaced' | 'replaces'
> & {
  file: string;
  look?: CouncilLook;
  /** Why conversations can't start it. Unlike a subagent's, it never stops the others. */
  error?: string;
};

type CouncilDirectoryLimit = SubagentDirectory & { problem: string };

export type CouncilFiles = {
  folders: SubagentDirectory[];
  files: CouncilFile[];
  limits: CouncilDirectoryLimit[];
};
