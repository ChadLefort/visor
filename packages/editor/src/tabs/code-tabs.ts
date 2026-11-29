import { latest } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { workspace } from '../workspace/store';
import type { FolderTabs } from '../workspace/store';
import { isViewTab } from './view-tabs';

const NONE: FolderTabs = { paths: [] };

export const withTab = ({ paths, active, previous }: FolderTabs, path: string): FolderTabs => {
  const before = active && active !== path ? active : previous;

  return {
    paths: paths.includes(path) ? paths : [...paths, path],
    active: path,
    ...(before ? { previous: before } : {}),
  };
};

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

export const otherTab = ({ paths, previous }: FolderTabs, path: string | undefined) => {
  if (previous && previous !== path && paths.includes(previous)) return previous;

  const at = path ? paths.indexOf(path) : -1;

  return paths[at + 1] ?? paths[at - 1];
};

export const withTabMoved = (tabs: FolderTabs, path: string, by: number): FolderTabs => {
  const at = tabs.paths.indexOf(path);
  const to = at + by;

  if (at < 0 || to < 0 || to >= tabs.paths.length) return tabs;

  const paths = tabs.paths.filter((item) => item !== path);

  paths.splice(to, 0, path);

  return { ...tabs, paths };
};

export const withTabsMoved = (
  { paths, active, previous, ...rest }: FolderTabs,
  moved: (path: string) => string,
): FolderTabs => ({
  ...rest,
  paths: paths.map(moved),
  ...(active ? { active: moved(active) } : {}),
  ...(previous ? { previous: moved(previous) } : {}),
});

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

export const openTab = (folder: string, path: string) => {
  const current = currentTabs(folder);

  if (current.active !== path || !current.paths.includes(path)) {
    change(folder, withTab(current, path));
  }
};

export const moveTab = (folder: string, path: string, by: number) =>
  change(folder, withTabMoved(currentTabs(folder), path, by));

export const moveTabFiles = (folder: string, moved: (path: string) => string) =>
  change(folder, withTabsMoved(currentTabs(folder), moved));

export const closeTab = (folder: string, path: string) => {
  const next = withoutTab(currentTabs(folder), path);

  change(folder, next);

  return next.active;
};

export const missingTabs = (
  folder: string,
  files: { path: string }[],
  isDirty: (path: string) => boolean,
) => {
  const exists = new Set(files.map(({ path }) => path));

  return folderTabs(folder).paths.filter(
    (path) => !isViewTab(path) && !exists.has(path) && !isDirty(path),
  );
};
