import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useLeaveGuard } from '@visor/editor/file-editor/drafts';
import { codeFoldersOptions } from '@visor/editor/queries';
import { workspace } from '@visor/editor/workspace/store';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import { useConversationRow } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import type { DashboardSearch } from '~/web/router/search';
import { useDashboardView, useSelectedTicket } from '~/web/router/workspace-state';

// Where the owner was before Code, so closing it goes back there rather than to the last file.
let outsideCode: string | undefined;

const useTrackOutsideCode = () => {
  const { pathname, href } = useLocation();

  useEffect(() => {
    if (pathname !== '/code') outsideCode = href;
  }, [pathname, href]);
};

/** What the Code view needs from every other view too. */
export const useCodeEverywhere = () => {
  useTrackOutsideCode();
  useLeaveGuard();
};

export const useCloseCode = () => {
  const router = useRouter();

  return () => router.history.push(outsideCode ?? '/');
};

export const useRememberFolder = (folder: string | undefined) => {
  useEffect(() => {
    if (folder) workspace.setState({ folder });
  }, [folder]);
};

// The folder the owner is in: the Code view's, the open item's worktree or folder, or the project
// a new chat starts in. Elsewhere, the folder last browsed or the first one.
export const useCodeFolder = (enabled = true) => {
  const dashboard = useDashboard().data;
  const [view] = useDashboardView();
  const [key] = useSelectedTicket();
  const search: { folder?: string; project?: string } = useSearch({ strict: false });
  // Other views keep the Code view's search when the owner moves on, so only it reads the folder.
  const viewing = view === 'code' ? search.folder : undefined;
  const folders = useQuery({ ...codeFoldersOptions, enabled });
  const remembered = useStore(workspace, (state) => state.folder);

  // Development shows the newest ticket until one is chosen.
  const shown = key ?? (view === 'conversation' ? dashboard?.tickets[0]?.key : undefined);

  const item = useConversationRow(dashboard, shown);

  const preferred = viewing ?? item?.workspace ?? item?.repository ?? search.project ?? remembered;

  const folder = folders.data?.some((candidate) => candidate.path === preferred)
    ? preferred
    : folders.data?.[0]?.path;

  return { folder, folders };
};

/** Code's terminal: a shell in the folder it browses, or the item's own for a worktree. */
export const useCodeTerminal = (active: boolean) => {
  const { folder, folders } = useCodeFolder(active);
  const match = active ? folders.data?.find((item) => item.path === folder) : undefined;

  return match && { id: match.terminal, folder: match.path };
};

/** Opens the Code view at a folder, and optionally a file and line, keeping the layout. */
export const useOpenCode = () => {
  const navigate = useNavigate();

  return (folder: string, file?: string, line?: number) => {
    void navigate({
      to: '/code',
      search: (previous: DashboardSearch) => ({
        terminal: previous.terminal,
        folder,
        file,
        line,
      }),
    });
  };
};
