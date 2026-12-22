import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import * as z from 'zod/mini';

import { useConversationPart } from '../backend/live';
import { useRun } from '../conversation/useRun';
import { useChatStore } from './store';

export const useArchive = (key?: string) => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const { toast } = useToast();
  const archived = useConversationPart(key, ({ ticket }) => Boolean(ticket.archivedAt)) ?? false;

  const toggle = () =>
    run(async () => {
      await chats.post('/api/conversations/archive', { key, archived: !archived }, z.unknown());

      if (archived) return toast('Back with your other chats.');

      const { key: open, newChat } = store.getState();

      if (open === key) newChat();

      toast('Archived. Space, then A, lists your archived chats.', 'info');
    });

  return { archived, toggle };
};
