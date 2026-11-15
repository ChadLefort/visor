import { hasFields, isRecordOf, isStringList, persistedStore } from '@visor/ui/state/persisted';

/** The files open in one folder, and which of them is showing. */
export type FolderTabs = {
  paths: string[];
  active?: string;
  /** The one showing before this, for going back and forth between two. */
  previous?: string;
  /** The last one was closed, so the project shows nothing rather than its README again. */
  closed?: true;
};

/** As Vim's `:vs` and `:sp` have them: the second pane to the right of the first, or below it. */
export type SplitDirection = 'right' | 'below';

export type PaneName = 'first' | 'second';

/**
 * The second pane of a project's Code view. The first pane's file is the address's. Two panes is all
 * there is, and the terminal takes the second one's place for as long as it's showing.
 */
export type CodeSplit = {
  direction: SplitDirection;
  focus: PaneName;
  file?: string;
  line?: number;
  terminal?: true;
  /** The first pane's share, in percent. */
  size?: number;
};

/** Each project's Code view on this device, by folder. */
type Workspace = {
  tabs: Record<string, FolderTabs>;
  /** The tabs closed, most recent first, to reopen. */
  closed: Record<string, string[]>;
  /** The files opened, most recent first, to pick from. */
  recent: Record<string, string[]>;
  splits: Record<string, CodeSplit>;
  /** The folder last browsed, for views that have no folder of their own. */
  folder?: string;
  /** The folder picker's words as they last showed, so its bone is as wide while folders load. */
  folderLabel?: string;
};

const isTabs = (value: unknown): value is FolderTabs => {
  const { paths, active, previous, closed } = (value ?? {}) as Record<string, unknown>;

  return (
    isStringList(paths) &&
    (active === undefined || typeof active === 'string') &&
    (previous === undefined || typeof previous === 'string') &&
    (closed === undefined || closed === true)
  );
};

const isSplit = (value: unknown): value is CodeSplit => {
  const direction = (value as Partial<CodeSplit> | null)?.direction;

  return direction === 'right' || direction === 'below';
};

const isLists = (value: unknown) => isRecordOf(value, isStringList);

export const workspace = persistedStore<Workspace>({
  key: 'visor:code:workspace',
  defaults: { tabs: {}, closed: {}, recent: {}, splits: {} },
  accept: (value): value is Workspace =>
    hasFields<Workspace>(value, {
      tabs: (field) => isRecordOf(field, isTabs),
      closed: isLists,
      recent: isLists,
      splits: (field) => isRecordOf(field, isSplit),
      folder: (field) => typeof field === 'string',
      folderLabel: (field) => typeof field === 'string',
    }),
});
