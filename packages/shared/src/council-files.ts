import * as z from 'zod/mini';

import type { CouncilLineup } from './council';
import { DEFINITION_NAME } from './definition-name';
import {
  SUBAGENT_FILE_LIMIT,
  SUBAGENT_NAME_ERROR,
  type SubagentFile,
  type SubagentFolder,
} from './subagent-files';

const PathSchema = z.string().check(z.minLength(1), z.maxLength(4096));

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

const NewNameSchema = z.string().check(z.regex(DEFINITION_NAME, SUBAGENT_NAME_ERROR));

const TextSchema = z.string().check(z.maxLength(SUBAGENT_FILE_LIMIT));

// Visor's `councils` folders, or Pi's `prompts` folders, at the project's level or every project's.
const place = {
  project: z.optional(PathSchema),
  folder: z.enum(['visor', 'pi']),
  file: FileSchema,
};

export const CouncilSaveSchema = z.strictObject({ ...place, text: TextSchema });

/** A new council always goes in Visor's folder, from a template that runs as it is. */
export const CouncilCreateSchema = z.strictObject({
  project: z.optional(PathSchema),
  name: NewNameSchema,
});

export const CouncilRenameSchema = z.strictObject({ ...place, to: NewNameSchema });

export const CouncilRemoveSchema = z.strictObject(place);

export const CouncilCheckSchema = z.strictObject({
  name: z.string().check(z.minLength(1), z.maxLength(200)),
  text: TextSchema,
});

/** What a council file's front matter gives: what it's for and who runs it. */
export type CouncilLook = { description?: string; lineup: CouncilLineup };

/** What Visor reads from a council's text, or what's wrong with it. */
export type CouncilCheck = { look: CouncilLook } | { error: string };

/**
 * One council file, as Settings lists and edits it. `folder` is `visor` for Visor's `councils`
 * folders and `pi` for Pi's `prompts` folders. `name` is what conversations call it: the name of the
 * file it leads to.
 */
export type CouncilFile = Pick<
  SubagentFile,
  'scope' | 'folder' | 'name' | 'path' | 'target' | 'writable' | 'text' | 'replaced' | 'replaces'
> & {
  /** Where it is in its folder, without `.md`, which names it to every action. */
  file: string;
  look?: CouncilLook;
  /** Why conversations can't start it. Unlike a subagent's, it never stops the others. */
  error?: string;
};

/** A folder with more in it than Visor reads, so councils past the limit are left out. */
export type CouncilFolderLimit = SubagentFolder & { problem: string };

export type CouncilFiles = {
  folders: SubagentFolder[];
  files: CouncilFile[];
  limits: CouncilFolderLimit[];
};
