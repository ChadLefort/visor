import type { ConversationActions } from '../backend/actions';
import { joinDrafts } from '../screen/drafts';
import { useChatStore } from '../screen/store';
import { useRun } from './useRun';

export const useTakeBack = (key: string, actions: ConversationActions) => {
  const store = useChatStore();
  const run = useRun();

  return (id: string) =>
    run(async () => {
      const { content, images } = await actions.withdraw(id);
      const { drafts, draft, changeImages, write } = store.getState();

      draft(key, joinDrafts(drafts[key], content));
      changeImages(key, (current) => [
        ...current,
        ...images.map((image) => ({ id: crypto.randomUUID(), image })),
      ]);
      write();
    });
};
