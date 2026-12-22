import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { useState } from 'react';

import { startChat } from '../backend/actions';
import { NEW_CHAT_DRAFT, useChatStore } from '../screen/store';
import type { ChatPlace } from './place';
import { useStartAgent } from './useStartAgent';

type Opening = { content: string; files: FileMention[] };

export const useNewChat = (place: ChatPlace) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();
  const [worktree, setWorktree] = useState(false);
  const { agent, settings, chosen, choose } = useStartAgent();

  const start = useMutation({
    mutationFn: ({ content, files }: Opening) =>
      startChat(chats, {
        content,
        fileMentions: files,
        folder: worktree ? place.repository : place.folder,
        mode: worktree ? 'worktree' : 'folder',
        readMentions: true,
        ...(chosen ? { agent: chosen } : {}),
      }),
    onSuccess: ({ key }) => {
      const { openChat, unstash } = store.getState();

      unstash(NEW_CHAT_DRAFT);
      openChat(key);
    },
    onError: (error, { content }) => {
      store.getState().draft(NEW_CHAT_DRAFT, content);
      toast(errorMessage(error), 'error');
    },
  });

  return {
    agent,
    settings,
    choose,
    worktree,
    toggleWorktree: place.branch ? () => setWorktree(!worktree) : undefined,
    starting: start.isPending ? start.variables.content : undefined,
    start: (content: string, files: FileMention[] = []) => start.mutate({ content, files }),
  };
};

export type NewChat = ReturnType<typeof useNewChat>;
