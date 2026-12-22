import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { MAX_CHAT_TITLE, RENAME_CHAT_ERROR } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';

import type { ConversationActions } from '../backend/actions';
import { draftKeyOf, useChatStore } from '../screen/store';
import type { Editor } from '../window/editor';

export const useTitleEditor = (
  { key, summary }: Ticket,
  { rename }: ConversationActions,
): Editor => {
  const store = useChatStore();
  const { toast } = useToast();
  const run = useRun();

  const keep = (title: string) =>
    store.getState().draft(draftKeyOf({ key, editing: { what: 'title' } }), title);

  return {
    label: 'Rename',
    tip: 'What the chat is called in every list.',
    placeholder: 'Name the chat...',
    blank: true,
    save: (text) => {
      const title = text.replaceAll(/\s+/g, ' ').trim();

      if (title.length > MAX_CHAT_TITLE) {
        toast(RENAME_CHAT_ERROR, 'error');

        return false;
      }

      if (title && title !== summary) {
        run(
          () => rename(title),
          () => keep(title),
        );
      }

      return true;
    },
  };
};
