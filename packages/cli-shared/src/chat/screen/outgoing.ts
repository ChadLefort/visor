import { mentionedFiles } from '@visor/shared/composer/mention-options';

import { joinAttached, NOTHING_ATTACHED, withAttached } from '../drafts/attached';
import type { Attached } from '../drafts/attached';
import { filesOf, imagesOf, NO_ATTACHMENTS, readyOf } from '../drafts/attachments';
import type { Attachment, DraftAttachment } from '../drafts/attachments';
import { attachmentsWith, boxFilled, joinDrafts } from '../drafts/drafts';
import type { Unsent } from '../drafts/drafts';
import type { ChatState, ChatStore } from './store';

export type Outgoing = ReturnType<typeof outgoing>;

type Letter = { text: string; carries?: 'all' | 'comments' };

const STILL_ATTACHING = 'Wait until everything is attached, then send it again.';

const allReady = (attachments: readonly DraftAttachment[]) => {
  const ready = readyOf(attachments);

  if (ready.length < attachments.length) throw new Error(STILL_ATTACHING);

  return ready;
};

const carried = (waiting: Attached, carries: Letter['carries']): [Attached, Attached] => {
  if (!carries) return [NOTHING_ATTACHED, waiting];

  const { quote, comments } = waiting;

  return carries === 'all' ? [waiting, NOTHING_ATTACHED] : [{ comments }, { quote, comments: [] }];
};

export const hasDraft = (state: ChatState, to: string) => {
  const { quote, comments } = state.attached[to] ?? NOTHING_ATTACHED;

  return boxFilled(state, to) || Boolean(quote ?? comments.length);
};

const written = (state: ChatState, to: string, { text, carries }: Letter, words: string) => {
  const [going, staying] = carried(state.attached[to] ?? NOTHING_ATTACHED, carries);

  const taken =
    carries === 'comments'
      ? NO_ATTACHMENTS
      : allReady(attachmentsWith(text, state.attachments[to]));

  const content = withAttached(words, going, filesOf(taken));
  const parts = [...taken, ...going.comments].map(({ id }) => id);

  const before = state.unsent[to]?.find(
    (each) => each.content === content && Bun.deepEquals(each.parts, parts),
  );

  const requestId = before?.requestId ?? crypto.randomUUID();

  return { going, staying, taken, before, letter: { text, content, parts, requestId } };
};

export const outgoing = (store: ChatStore, to: string, { text, carries }: Letter) => {
  const fileMentions = mentionedFiles(text, store.getState().files[to] ?? []);
  let attachments: readonly Attachment[] = NO_ATTACHMENTS;
  let attached = NOTHING_ATTACHED;
  let sent: Unsent | undefined;

  return {
    take: (words = text) => {
      const state = store.getState();

      const { going, staying, taken, letter, before } = written(
        state,
        to,
        { text, carries },
        words,
      );

      attached = going;
      attachments = taken;
      sent = letter;

      if (taken.length) state.changeAttachments(to, () => NO_ATTACHMENTS);

      if (carries) state.changeAttached(to, () => staying);

      state.changeUnsent(to, (unsent) =>
        unsent.filter((each) => each !== before && !(text && each.text === text)),
      );
      state.toLatest();

      return {
        content: letter.content,
        requestId: letter.requestId,
        fileMentions,
        images: imagesOf(taken).map(({ image }) => image),
      };
    },
    carried: () => attached.comments,
    giveBack: () => {
      const { drafts, draft, attach, changeAttachments, changeAttached, changeUnsent } =
        store.getState();

      const unsent = sent;

      if (unsent) changeUnsent(to, (others) => [...others, unsent]);

      draft(to, joinDrafts(text, drafts[to]));

      for (const file of fileMentions) attach(to, file);

      changeAttachments(to, (current) => [...attachments, ...current]);
      changeAttached(to, (current) => joinAttached(attached, current));
    },
  };
};
