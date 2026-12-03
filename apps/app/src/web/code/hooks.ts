import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useLeaveGuard } from '@visor/editor/file-editor/drafts';
import { codeDirectoriesOptions } from '@visor/editor/queries';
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

export const useCodeEverywhere = () => {
  useTrackOutsideCode();
  useLeaveGuard();
};

export const useCloseCode = () => {
  const router = useRouter();

  return () => router.history.push(outsideCode ?? '/');
};

export const useRememberDirectory = (directory: string | undefined) => {
  useEffect(() => {
    if (directory) workspace.setState({ folder: directory });
  }, [directory]);
};

export const useCodeDirectory = (enabled = true) => {
  const dashboard = useDashboard().data;
  const [view] = useDashboardView();
  const [key] = useSelectedTicket();
  const search: { folder?: string; project?: string } = useSearch({ strict: false });
  // oxlint-disable-next-line visor/comments
  // Other views keep the Code view's search when the owner moves on, so only it reads the directory.
  const viewing = view === 'code' ? search.folder : undefined;
  const directories = useQuery({ ...codeDirectoriesOptions, enabled });
  const remembered = useStore(workspace, (state) => state.folder);

  const shown = key ?? (view === 'conversation' ? dashboard?.tickets[0]?.key : undefined);

  const item = useConversationRow(dashboard, shown);

  const preferred = viewing ?? item?.workspace ?? item?.repository ?? search.project ?? remembered;

  const directory = directories.data?.some((candidate) => candidate.path === preferred)
    ? preferred
    : directories.data?.[0]?.path;

  return { folder: directory, folders: directories };
};

export const useCodeTerminal = (active: boolean) => {
  const { folder: directory, folders: directories } = useCodeDirectory(active);
  const match = active ? directories.data?.find((item) => item.path === directory) : undefined;

  return match && { id: match.terminal, folder: match.path };
};

export const useOpenCode = () => {
  const navigate = useNavigate();

  return (directory: string, file?: string, line?: number) => {
    void navigate({
      to: '/code',
      search: (previous: DashboardSearch) => ({
        terminal: previous.terminal,
        folder: directory,
        file,
        line,
      }),
    });
  };
};
