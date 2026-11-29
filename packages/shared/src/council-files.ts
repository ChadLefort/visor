import * as z from 'zod/mini';

import { COUNCIL_SOURCES, type CouncilLineup } from './council';
import {
  DefinitionTextSchema,
  NewDefinitionNameSchema,
  ProjectPathSchema,
} from './definition-files';
import type { SubagentFile, SubagentFolder } from './subagent-files';

/**
 * A council file by where it is in its folder, without `.md`: `co/co-review` for one Pi keeps in a
 * subfolder. Never a path out of the folder; the server finds it among the folder's councils.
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

/** A new council always goes in Visor's folder, from a template that runs as it is. */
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

/** A folder with more in it than Visor reads, so councils past the limit are left out. */
type CouncilFolderLimit = SubagentFolder & { problem: string };

export type CouncilFiles = {
  folders: SubagentFolder[];
  files: CouncilFile[];
  limits: CouncilFolderLimit[];
};
