import type { ConversationActions } from '../backend/actions';
import { joinDrafts } from '../drafts/drafts';
import { useChatStore } from '../screen/store';

export const useTakeBack = (key: string, actions: ConversationActions) => {
  const store = useChatStore();

  return async (id: string) => {
    const { content, images } = await actions.withdraw(id);
    const { drafts, draft, changeAttachments, write } = store.getState();

    draft(key, joinDrafts(drafts[key], content));
    changeAttachments(key, (current) => [
      ...current,
      ...images.map((image) => ({ kind: 'image' as const, id: crypto.randomUUID(), image })),
    ]);
    write();
  };
};
