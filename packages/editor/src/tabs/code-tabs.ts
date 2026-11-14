import { latest } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { draftKey } from '../file-editor/drafts';
import { type FolderTabs, workspace } from '../workspace/store';

const NONE: FolderTabs = { paths: [] };

export const withTab = ({ paths, active, previous }: FolderTabs, path: string): FolderTabs => {
  const before = active && active !== path ? active : previous;

  return {
    paths: paths.includes(path) ? paths : [...paths, path],
    active: path,
    ...(before ? { previous: before } : {}),
  };
};

/** Closing the file that's showing moves to the tab beside it, as an editor does. */
export const withoutTab = ({ paths, active, previous }: FolderTabs, path: string): FolderTabs => {
  const at = paths.indexOf(path);
  const left = paths.filter((item) => item !== path);

  return {
    paths: left,
    active: active === path ? (left[at] ?? left[at - 1]) : active,
    ...(previous && previous !== path ? { previous } : {}),
    ...(left.length ? {} : { closed: true as const }),
  };
};

/** The tab to go back to: the last one showing, or else the one beside this. */
export const otherTab = ({ paths, previous }: FolderTabs, path: string | undefined) => {
  if (previous && previous !== path && paths.includes(previous)) return previous;

  const at = path ? paths.indexOf(path) : -1;

  return paths[at + 1] ?? paths[at - 1];
};

/** The tab order with this one moved along, which stops at either end. */
export const withTabMoved = (tabs: FolderTabs, path: string, by: number): FolderTabs => {
  const at = tabs.paths.indexOf(path);
  const to = at + by;

  if (at < 0 || to < 0 || to >= tabs.paths.length) return tabs;

  const paths = tabs.paths.filter((item) => item !== path);

  paths.splice(to, 0, path);

  return { ...tabs, paths };
};

/** The same tabs in the same order, once the files in them have moved. */
export const withTabsMoved = (
  { paths, active, previous, ...rest }: FolderTabs,
  moved: (path: string) => string,
): FolderTabs => ({
  ...rest,
  paths: paths.map(moved),
  ...(active ? { active: moved(active) } : {}),
  ...(previous ? { previous: moved(previous) } : {}),
});

/** Short names for tabs, with the folder as well where two files share a name. */
export const tabLabels = (paths: string[]) => {
  const name = (path: string) => path.split('/').at(-1) ?? path;

  return new Map(
    paths.map((path) => {
      const shared = paths.some((other) => other !== path && name(other) === name(path));
      const folder = path.split('/').at(-2);

      return [path, { name: name(path), folder: shared ? folder : undefined }] as const;
    }),
  );
};

export const folderTabs = (folder: string) => workspace.getState().tabs[folder] ?? NONE;

// Read again first, so a change here can't drop one another window just made.
const currentTabs = (folder: string) => latest(workspace).tabs[folder] ?? NONE;

const change = (folder: string, next: FolderTabs) =>
  workspace.setState(({ tabs }) => ({ tabs: { ...tabs, [folder]: next } }));

export const useFolderTabs = (folder: string | undefined) =>
  useStore(workspace, ({ tabs }) => (folder ? (tabs[folder] ?? NONE) : NONE));

// Tabs opened since the file list was read, which may not be in it yet.
const openedAt = new Map<string, number>();

export const openTab = (folder: string, path: string) => {
  const current = currentTabs(folder);

  if (!current.paths.includes(path)) openedAt.set(draftKey(folder, path), Date.now());

  if (current.active !== path || !current.paths.includes(path))
    change(folder, withTab(current, path));
};

export const moveTab = (folder: string, path: string, by: number) =>
  change(folder, withTabMoved(currentTabs(folder), path, by));

export const moveTabFiles = (folder: string, moved: (path: string) => string) => {
  const current = currentTabs(folder);

  // The file list may not know about the new paths yet, as with any newly opened tab.
  for (const path of current.paths) {
    openedAt.delete(draftKey(folder, path));
    openedAt.set(draftKey(folder, moved(path)), Date.now());
  }

  change(folder, withTabsMoved(current, moved));
};

export const closeTab = (folder: string, path: string) => {
  const next = withoutTab(currentTabs(folder), path);

  openedAt.delete(draftKey(folder, path));
  change(folder, next);

  return next.active;
};

/**
 * The tabs whose files are gone from a list read at `readAt`. A tab with unsaved edits isn't one of
 * them, and nor is one opened since, whose file the list may just not know about yet.
 */
export const missingTabs = (
  folder: string,
  files: { path: string }[],
  readAt: number,
  isDirty: (path: string) => boolean,
) => {
  const exists = new Set(files.map(({ path }) => path));

  return folderTabs(folder).paths.filter((path) => {
    const key = draftKey(folder, path);
    const opened = openedAt.get(key) ?? 0;

    // Once a list read since has it, it's no longer new.
    if (exists.has(path) && opened <= readAt) openedAt.delete(key);

    return !exists.has(path) && !isDirty(path) && opened <= readAt;
  });
};
