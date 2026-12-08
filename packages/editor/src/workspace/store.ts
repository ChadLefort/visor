import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

import { WORKSPACE_KEY } from './workspace-key';

export type DirectoryTabs = {
  paths: string[];
  active?: string;
  previous?: string;
  /** The last one was closed, so the project shows nothing rather than its README again. */
  closed?: true;
};

export type SplitDirection = 'right' | 'below';

export const PANE_NAMES = ['first', 'second'] as const;

export type PaneName = (typeof PANE_NAMES)[number];

export type CodeSplit = {
  direction: SplitDirection;
  focus: PaneName;
  file?: string;
  line?: number;
  terminal?: true;
  size?: number;
};

type Workspace = {
  tabs: Record<string, DirectoryTabs>;
  closed: Record<string, string[]>;
  recent: Record<string, string[]>;
  splits: Record<string, CodeSplit>;
  folder?: string;
  folderLabel?: string;
};

const ListsSchema = z.record(z.string(), z.array(z.string()));

export const workspace = persistedStore<Workspace>({
  key: WORKSPACE_KEY,
  defaults: { tabs: {}, closed: {}, recent: {}, splits: {} },
  schema: z.partial(
    z.object({
      tabs: z.record(
        z.string(),
        z.object({
          paths: z.array(z.string()),
          active: z.optional(z.string()),
          previous: z.optional(z.string()),
          closed: z.optional(z.literal(true)),
        }),
      ),
      closed: ListsSchema,
      recent: ListsSchema,
      splits: z.record(
        z.string(),
        z.object({
          direction: z.enum(['right', 'below']),
          focus: z.enum(PANE_NAMES),
          file: z.optional(z.string()),
          line: z.optional(z.number()),
          terminal: z.optional(z.literal(true)),
          size: z.optional(z.number()),
        }),
      ),
      folder: z.string(),
      folderLabel: z.string(),
    }),
  ),
});
