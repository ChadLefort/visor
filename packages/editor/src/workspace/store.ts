import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

import { WORKSPACE_KEY } from './workspace-key';

export const PANE_NAMES = ['first', 'second'] as const;

export type PaneName = (typeof PANE_NAMES)[number];

const DirectoryTabsSchema = z.object({
  paths: z.array(z.string()),
  active: z.optional(z.string()),
  previous: z.optional(z.string()),
  closed: z.optional(z.literal(true)),
});

export type DirectoryTabs = z.infer<typeof DirectoryTabsSchema>;

const CodeSplitSchema = z.object({
  direction: z.enum(['right', 'below']),
  focus: z.enum(PANE_NAMES),
  file: z.optional(z.string()),
  line: z.optional(z.number()),
  terminal: z.optional(z.literal(true)),
  size: z.optional(z.number()),
});

export type CodeSplit = z.infer<typeof CodeSplitSchema>;

export type SplitDirection = CodeSplit['direction'];

const ListsSchema = z.record(z.string(), z.array(z.string()));

const WorkspaceSchema = z.object({
  tabs: z.record(z.string(), DirectoryTabsSchema),
  closed: ListsSchema,
  recent: ListsSchema,
  splits: z.record(z.string(), CodeSplitSchema),
  folder: z.optional(z.string()),
  folderLabel: z.optional(z.string()),
});

export const workspace = persistedStore<z.infer<typeof WorkspaceSchema>>({
  key: WORKSPACE_KEY,
  defaults: { tabs: {}, closed: {}, recent: {}, splits: {} },
  schema: z.partial(WorkspaceSchema),
});
