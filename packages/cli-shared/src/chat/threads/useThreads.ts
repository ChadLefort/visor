import { reviewFiles } from '@visor/shared/comment-threads/open-threads';
import { directoryComments } from '@visor/shared/comment-threads/threads';
import { conversationsOf } from '@visor/shared/home/dashboard';

import { useDashboardPart } from '../backend/live';
import { NONE_SENT } from '../drafts/sent';
import { useChat } from '../screen/store';

export const useThreads = (folder?: string) => {
  const conversations = useDashboardPart(conversationsOf) ?? [];
  const sent = useChat((state) => state.sent[folder ?? '']) ?? NONE_SENT;

  return directoryComments(conversations, folder, sent);
};

export const useOpenThreads = (key: string, folder?: string) =>
  reviewFiles(key, useThreads(folder));
