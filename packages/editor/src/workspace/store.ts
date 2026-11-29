import { hasFields, isRecordOf, isStringList, persistedStore } from '@visor/ui/state/persisted';

export type FolderTabs = {
  paths: string[];
  active?: string;
  previous?: string;
  /** The last one was closed, so the project shows nothing rather than its README again. */
  closed?: true;
};

export type SplitDirection = 'right' | 'below';

export type PaneName = 'first' | 'second';

export type CodeSplit = {
  direction: SplitDirection;
  focus: PaneName;
  file?: string;
  line?: number;
  terminal?: true;
  /** The first pane's share, in percent. */
  size?: number;
};

type Workspace = {
  tabs: Record<string, FolderTabs>;
  closed: Record<string, string[]>;
  recent: Record<string, string[]>;
  splits: Record<string, CodeSplit>;
  folder?: string;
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
