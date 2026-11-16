import * as z from 'zod/mini';

import { INSTRUCTIONS_LIMIT } from './instructions';
import { AGENT_COLORS } from './stage-agents';
import { ThinkingLevelSchema } from './types';

/** A definition's size on disk, in bytes, which the catalog refuses to read past. */
export const SUBAGENT_FILE_LIMIT = 64_000;

/** Visor's own folder and Pi's, at each level. Visor's wins for a name both define. */
export const SUBAGENT_FOLDERS = ['visor', 'pi'] as const;

export type SubagentFolderKind = (typeof SUBAGENT_FOLDERS)[number];

const PathSchema = z.string().check(z.minLength(1), z.maxLength(4096));

// A file that's already there, whatever it's called, as long as it stays in its folder.
const NameSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(200), z.regex(/^[^./\\\0][^/\\\0]*$/u));

/** A name `@` can mention: letters and numbers, then dots, underscores and hyphens too. */
export const SUBAGENT_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u;

export const SUBAGENT_NAME_ERROR =
  'Use letters, numbers, dots, hyphens and underscores, starting with a letter or number.';

const NewNameSchema = z.string().check(z.regex(SUBAGENT_NAME, SUBAGENT_NAME_ERROR));

const TextSchema = z.string().check(z.maxLength(SUBAGENT_FILE_LIMIT));

// Never a path: the project is checked against the owner's, and the folder is one of its two.
const place = {
  project: z.optional(PathSchema),
  folder: z.enum(SUBAGENT_FOLDERS),
  name: NameSchema,
};

export const SubagentSaveSchema = z.strictObject({ ...place, text: TextSchema });

export const SubagentCreateSchema = z.strictObject({
  ...place,
  name: NewNameSchema,
  text: TextSchema,
});

export const SubagentRenameSchema = z.strictObject({ ...place, to: NewNameSchema });

export const SubagentRemoveSchema = z.strictObject(place);

export const SubagentCheckSchema = z.strictObject({ name: NameSchema, text: TextSchema });

export const ProjectInstructionsSchema = z.strictObject({
  project: PathSchema,
  text: z.string().check(z.maxLength(INSTRUCTIONS_LIMIT)),
});

/** What a definition's front matter gives a subagent, as the list and the editor show it. */
export const SubagentLookSchema = z.object({
  description: z.string(),
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(ThinkingLevelSchema),
  enabled: z.boolean(),
});

export type SubagentLook = z.infer<typeof SubagentLookSchema>;

/** What Visor reads from a definition's text, or what's wrong with it. */
export type SubagentCheck = { look: SubagentLook } | { error: string };

/** One of the folders Visor reads definitions from. */
export type SubagentFolder = {
  scope: 'global' | 'project';
  folder: SubagentFolderKind;
  path: string;
};

/** One definition file, as Settings lists and edits it. */
export type SubagentFile = Pick<SubagentFolder, 'scope' | 'folder'> & {
  name: string;
  path: string;
  /** Where the file links to, when it's a symbolic link. Saving writes there. */
  target?: string;
  writable: boolean;
  text: string;
  look?: SubagentLook;
  /** Why Visor can't read it, which stops every definition from loading until it's fixed. */
  error?: string;
  /** A definition of the same name in a folder above this one wins. */
  replaced?: true;
  /** This one wins over a definition of the same name in a folder below it. */
  replaces?: true;
};

export type SubagentFiles = { folders: SubagentFolder[]; files: SubagentFile[] };
