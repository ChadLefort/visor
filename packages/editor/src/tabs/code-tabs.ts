import { latest } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { discardDraft, draftKey } from '../file-editor/drafts';
import { nameOf } from '../tree/paths';
import { workspace } from '../workspace/store';
import type { DirectoryTabs } from '../workspace/store';
import { isViewTab } from './view-tabs';

const NONE: DirectoryTabs = { paths: [] };

const withTab = ({ paths, active, previous }: DirectoryTabs, path: string): DirectoryTabs => {
  const before = active && active !== path ? active : previous;

  return {
    paths: paths.includes(path) ? paths : [...paths, path],
    active: path,
    ...(before ? { previous: before } : {}),
  };
};

const withoutTab = ({ paths, active, previous }: DirectoryTabs, path: string): DirectoryTabs => {
  const at = paths.indexOf(path);
  const left = paths.filter((item) => item !== path);

  return {
    paths: left,
    active: active === path ? (left[at] ?? left[at - 1]) : active,
    ...(previous && previous !== path ? { previous } : {}),
    ...(left.length ? {} : { closed: true as const }),
  };
};

export const otherTab = ({ paths, previous }: DirectoryTabs, path: string | undefined) => {
  if (previous && previous !== path && paths.includes(previous)) return previous;

  const at = path ? paths.indexOf(path) : -1;

  return paths[at + 1] ?? paths[at - 1];
};

const withTabMoved = (tabs: DirectoryTabs, path: string, by: number): DirectoryTabs => {
  const at = tabs.paths.indexOf(path);
  const to = at + by;

  if (at < 0 || to < 0 || to >= tabs.paths.length) return tabs;

  const paths = tabs.paths.filter((item) => item !== path);

  paths.splice(to, 0, path);

  return { ...tabs, paths };
};

const withTabsMoved = (
  { paths, active, previous, ...rest }: DirectoryTabs,
  moved: (path: string) => string,
): DirectoryTabs => ({
  ...rest,
  paths: paths.map(moved),
  ...(active ? { active: moved(active) } : {}),
  ...(previous ? { previous: moved(previous) } : {}),
});

export const tabLabels = (paths: string[]) =>
  new Map(
    paths.map((path) => {
      const shared = paths.some((other) => other !== path && nameOf(other) === nameOf(path));
      const directory = path.split('/').at(-2);

      return [path, { name: nameOf(path), folder: shared ? directory : undefined }] as const;
    }),
  );

export const directoryTabs = (directory: string) => workspace.getState().tabs[directory] ?? NONE;

// Read again first, so a change here can't drop one another window just made.
const currentTabs = (directory: string) => latest(workspace).tabs[directory] ?? NONE;

const change = (directory: string, next: DirectoryTabs) =>
  workspace.setState(({ tabs }) => ({ tabs: { ...tabs, [directory]: next } }));

export const useDirectoryTabs = (directory: string | undefined) =>
  useStore(workspace, ({ tabs }) => (directory ? (tabs[directory] ?? NONE) : NONE));

export const openTab = (directory: string, path: string) => {
  const current = currentTabs(directory);

  if (current.active !== path || !current.paths.includes(path)) {
    change(directory, withTab(current, path));
  }
};

export const moveTab = (directory: string, path: string, by: number) =>
  change(directory, withTabMoved(currentTabs(directory), path, by));

export const moveTabFiles = (directory: string, moved: (path: string) => string) =>
  change(directory, withTabsMoved(currentTabs(directory), moved));

const closeTab = (directory: string, path: string) =>
  change(directory, withoutTab(currentTabs(directory), path));

export const closeTabs = (
  directory: string,
  paths: readonly string[],
  showing: string | undefined,
  onClosed: (next: string | undefined) => void,
) => {
  const open = new Set(directoryTabs(directory).paths);

  for (const path of paths) {
    if (open.has(path)) closeTab(directory, path);

    discardDraft(draftKey(directory, path));
  }

  // After all of them, so the next tab isn't one that's going too.
  if (showing && paths.includes(showing)) onClosed(directoryTabs(directory).active);
};

export const missingTabs = (
  directory: string,
  files: { path: string }[],
  isDirty: (path: string) => boolean,
) => {
  const exists = new Set(files.map(({ path }) => path));

  return directoryTabs(directory).paths.filter(
    (path) => !isViewTab(path) && !exists.has(path) && !isDirty(path),
  );
};
