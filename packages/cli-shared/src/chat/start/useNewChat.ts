import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import type { FileMention } from '@visor/shared/code/file-mentions';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { useState } from 'react';

import { startChat } from '../backend/actions';
import { imageCount } from '../images/draft-image';
import { outgoing } from '../screen/outgoing';
import type { Outgoing } from '../screen/outgoing';
import { NEW_CHAT_DRAFT, useChatStore } from '../screen/store';
import type { ChatPlace } from './place';
import { useStartAgent } from './useStartAgent';

type Opening = {
  content: string;
  files: FileMention[];
  images: ImageAttachment[];
  giveBack: Outgoing['giveBack'];
};

const shownOf = ({ content, images }: Opening) => content || imageCount(images.length);

export const useNewChat = (place: ChatPlace) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();
  const [worktree, setWorktree] = useState(false);
  const { agent, settings, chosen, choose } = useStartAgent();

  const start = useMutation({
    mutationFn: ({ content, files, images }: Opening) =>
      startChat(chats, {
        content,
        fileMentions: files,
        images,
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
    onError: (error, { giveBack }) => {
      giveBack();
      toast(errorMessage(error), 'error');
    },
  });

  return {
    agent,
    settings,
    choose,
    worktree,
    toggleWorktree: place.branch ? () => setWorktree(!worktree) : undefined,
    starting: start.isPending ? shownOf(start.variables) : undefined,
    start: (content: string, files: FileMention[] = []) => {
      const { images, giveBack } = outgoing(store, NEW_CHAT_DRAFT, { text: content, files });

      start.mutate({ content, files, images: images(), giveBack });
    },
  };
};

export type NewChat = ReturnType<typeof useNewChat>;
