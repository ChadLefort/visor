import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { Ticket } from '@visor/shared/chats/ticket';
import { hasCheckout } from '@visor/shared/git/checkout';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import { panelActions } from '@visor/shared/git/panel-actions';
import { statusPoll } from '@visor/shared/git/status-poll';
import { useState } from 'react';

import { gitPath } from '../backend/actions';
import { useChat, useChatStore } from '../screen/store';
import { finishCommit, useCommitEditor } from './useCommit';
import { useGitActions } from './useGitActions';

const useGitStatus = (chat: string, wanted: boolean) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.status;

  return useQuery({
    queryKey: ['chat', 'git', chat],
    queryFn: ({ signal }) => chats.get(gitPath(path, chat), answer, signal),
    enabled: wanted,
    staleTime: 5000,
    refetchInterval: ({ state }) => statusPoll(state),
  });
};

export const useGit = (ticket: Ticket, shown: boolean) => {
  const { key } = ticket;
  const store = useChatStore();
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const reading = useChat((state) => shown && state.tab !== 'details');
  const writing = useChat((state) => state.editing?.what === 'commit');
  const checkout = hasCheckout(ticket);
  const { data: status, error } = useGitStatus(key, checkout && (reading || writing));

  const actions = useGitActions(key, ({ kind }) => {
    if (kind === 'commit') finishCommit(store, key);
  });

  const editor = useCommitEditor({
    chat: key,
    status,
    committing: actions.running === 'commit',
    run: actions.run,
  });

  const changed = status ? status.staged.length + status.unstaged.length : 0;
  const commits = scope === DEFAULT_SCOPE && changed > 0 && !status?.operation;

  return {
    ...actions,
    checkout,
    status,
    error,
    scope,
    setScope,
    offers: status && panelActions(status),
    editor,
    write: commits ? () => store.getState().edit({ what: 'commit' }) : undefined,
  };
};

export type Git = ReturnType<typeof useGit>;
