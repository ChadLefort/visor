import type { ConversationActions } from '../backend/actions';
import { useChatStore } from '../screen/store';
import { useRun } from './useRun';

export const useTakeBack = (key: string, actions: ConversationActions) => {
  const store = useChatStore();
  const run = useRun();

  return (id: string) =>
    run(async () => {
      const { content } = await actions.withdraw(id);
      const { drafts, draft, write } = store.getState();

      draft(key, [drafts[key], content].filter(Boolean).join('\n\n'));
      write();
    });
};
