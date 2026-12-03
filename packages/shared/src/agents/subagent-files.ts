import * as z from 'zod/mini';

import { ThinkingLevelSchema } from '../types';
import {
  DefinitionTextSchema,
  NewDefinitionNameSchema,
  ProjectPathSchema,
} from './definition-files';
import { INSTRUCTIONS_LIMIT } from './instructions';
import { AGENT_COLORS } from './stage-agents';

// oxlint-disable-next-line visor/comments
/** Visor's own directory and Pi's, at each level. Visor's wins for a name both define. */
export const SUBAGENT_DIRECTORIES = ['visor', 'pi'] as const;

export type SubagentDirectoryKind = (typeof SUBAGENT_DIRECTORIES)[number];

// oxlint-disable-next-line visor/comments
// A file that's already there, whatever it's called, as long as it stays in its directory.
const NameSchema = z
  .string()
  .check(z.minLength(1), z.maxLength(200), z.regex(/^[^./\\\0][^/\\\0]*$/u));

// oxlint-disable-next-line visor/comments
// Never a path: the project is checked against the owner's, and the directory is one of its two.
const place = {
  project: z.optional(ProjectPathSchema),
  folder: z.enum(SUBAGENT_DIRECTORIES),
  name: NameSchema,
};

export const SubagentSaveSchema = z.strictObject({ ...place, text: DefinitionTextSchema });

export const SubagentCreateSchema = z.strictObject({
  ...place,
  name: NewDefinitionNameSchema,
  text: DefinitionTextSchema,
});

export const SubagentRenameSchema = z.strictObject({ ...place, to: NewDefinitionNameSchema });

export const SubagentRemoveSchema = z.strictObject(place);

export const SubagentCheckSchema = z.strictObject({ name: NameSchema, text: DefinitionTextSchema });

export const ProjectInstructionsSchema = z.strictObject({
  project: ProjectPathSchema,
  text: z.string().check(z.maxLength(INSTRUCTIONS_LIMIT)),
});

export const SubagentLookSchema = z.object({
  description: z.string(),
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(ThinkingLevelSchema),
  enabled: z.boolean(),
});

export type SubagentLook = z.infer<typeof SubagentLookSchema>;

export type SubagentCheck = { look: SubagentLook } | { error: string };

export type SubagentDirectory = {
  scope: 'global' | 'project';
  folder: SubagentDirectoryKind;
  path: string;
};

export type SubagentFile = Pick<SubagentDirectory, 'scope' | 'folder'> & {
  name: string;
  path: string;
  /** Where the file links to, when it's a symbolic link. Saving writes there. */
  target?: string;
  writable: boolean;
  text: string;
  look?: SubagentLook;
  /** Why Visor can't read it, which stops every definition from loading until it's fixed. */
  error?: string;
  // oxlint-disable-next-line visor/comments
  /** A definition of the same name in a directory above this one wins. */
  replaced?: true;
  // oxlint-disable-next-line visor/comments
  /** This one wins over a definition of the same name in a directory below it. */
  replaces?: true;
};

export type SubagentFiles = { folders: SubagentDirectory[]; files: SubagentFile[] };
