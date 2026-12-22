import { CodeCommentSchema, withComment } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import { assertFitsMessage, feedbackWriter } from '@visor/shared/code/feedback';
import { keptQuote, quotedMessage } from '@visor/shared/composer/quote';
import { withFiles } from '@visor/shared/composer/uploads';
import type { UploadedFile } from '@visor/shared/composer/uploads';
import * as z from 'zod/mini';

import { fileLanguage } from '../code/code-colors';
import { mergedByChat } from '../screen/drafts';
import type { ByChat } from '../screen/drafts';

export const AttachedSchema = z.object({
  quote: z.optional(z.string()),
  comments: z.array(CodeCommentSchema),
});

export type Attached = z.infer<typeof AttachedSchema>;

export type AttachedState = {
  attached: ByChat<Attached>;
  changeAttached: (to: string, change: (current: Attached) => Attached) => void;
  quote: (to: string, text: string) => void;
  dropQuote: (to: string) => void;
  saveComment: (to: string, comment: CodeComment) => void;
  dropComment: (to: string, id: string) => void;
  restoreAttached: (kept: ByChat<Attached>) => void;
};

type SetAttached = (change: (state: AttachedState) => Partial<AttachedState>) => void;

export const NOTHING_ATTACHED: Attached = { comments: [] };

export const joinAttached = (first: Attached, second: Attached): Attached => ({
  quote: second.quote ?? first.quote,
  comments: [...first.comments, ...second.comments],
});

export const createAttached = (set: SetAttached): AttachedState => {
  const changeAttached: AttachedState['changeAttached'] = (to, change) =>
    set(({ attached }) => ({
      attached: { ...attached, [to]: change(attached[to] ?? NOTHING_ATTACHED) },
    }));

  const changeComments = (to: string, change: (comments: CodeComment[]) => CodeComment[]) =>
    changeAttached(to, ({ quote, comments }) => ({ quote, comments: change(comments) }));

  return {
    attached: {},
    changeAttached,
    quote: (to, text) => changeAttached(to, (current) => ({ ...current, quote: keptQuote(text) })),
    dropQuote: (to) => changeAttached(to, ({ comments }) => ({ comments })),
    saveComment: (to, comment) => changeComments(to, (comments) => withComment(comments, comment)),
    dropComment: (to, dropped) =>
      changeComments(to, (comments) => comments.filter(({ id }) => id !== dropped)),
    restoreAttached: (kept) =>
      set(({ attached }) => ({ attached: mergedByChat(attached, kept, joinAttached) })),
  };
};

const { feedbackMessage } = feedbackWriter(fileLanguage);

export const withAttached = (
  typed: string,
  { quote, comments }: Attached,
  files: UploadedFile[],
) => {
  const feedback = feedbackMessage({
    typed,
    comments: comments.filter(({ replyTo }) => !replyTo),
    snippets: comments.filter(({ replyTo }) => replyTo),
  });

  const content = withFiles(feedback, files);

  assertFitsMessage(content);

  return quote ? quotedMessage(quote, content) : content;
};
