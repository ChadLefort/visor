import { mentionedFiles } from '@visor/shared/composer/mention-options';

import { joinAttached, NOTHING_ATTACHED, withAttached } from '../attached/attached';
import type { Attached } from '../attached/attached';
import { filesOf, imagesOf, NO_ATTACHMENTS } from '../images/attachments';
import type { Attachment } from '../images/attachments';
import { attachmentsWith, boxFilled, joinDrafts } from './drafts';
import type { ChatState, ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; carries?: 'all' | 'comments' };

const sameAttachments = (one: readonly Attachment[], two: readonly Attachment[]) =>
  one.length === two.length && one.every(({ id }, index) => id === two[index]?.id);

const carried = (waiting: Attached, carries: Letter['carries']): [Attached, Attached] => {
  if (!carries) return [NOTHING_ATTACHED, waiting];

  const { quote, comments } = waiting;

  return carries === 'all' ? [waiting, NOTHING_ATTACHED] : [{ comments }, { quote, comments: [] }];
};

export const hasDraft = (state: ChatState, to: string) => {
  const { quote, comments } = state.attached[to] ?? NOTHING_ATTACHED;

  return (
    boxFilled(state, to) ||
    Boolean(state.uploading[to]?.length) ||
    Boolean(quote ?? comments.length)
  );
};

export const outgoing = (store: ChatStore, to: string, { text, carries }: Letter) => {
  const fileMentions = mentionedFiles(text, store.getState().files[to] ?? []);
  let attachments = NO_ATTACHMENTS;
  let attached = NOTHING_ATTACHED;
  let sent: { content: string; requestId: string } | undefined;

  return {
    take: (words = text) => {
      const state = store.getState();
      const before = state.unsent[to];
      const [going, staying] = carried(state.attached[to] ?? NOTHING_ATTACHED, carries);

      const taken =
        carries === 'comments' ? NO_ATTACHMENTS : attachmentsWith(text, state.attachments[to]);

      const content = withAttached(words, going, filesOf(taken));

      attached = going;
      attachments = taken;

      const unchanged = before?.content === content && sameAttachments(before.attachments, taken);

      sent = { content, requestId: unchanged ? before.requestId : crypto.randomUUID() };

      if (taken.length) state.changeAttachments(to, () => NO_ATTACHMENTS);

      if (carries) state.changeAttached(to, () => staying);

      state.keepUnsent(to);
      state.toLatest();

      return { ...sent, fileMentions, images: imagesOf(taken).map(({ image }) => image) };
    },
    carried: () => attached.comments,
    giveBack: () => {
      const { drafts, draft, attach, changeAttachments, changeAttached, keepUnsent } =
        store.getState();

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of fileMentions) attach(to, file);

      changeAttachments(to, (current) => [...attachments, ...current]);
      changeAttached(to, (current) => joinAttached(attached, current));

      if (sent) keepUnsent(to, { text, attachments, ...sent });
    },
  };
};
