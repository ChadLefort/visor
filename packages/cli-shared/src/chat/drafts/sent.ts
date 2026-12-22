import type { CodeComment } from '@visor/shared/code/comments';
import { withoutSent, withSent } from '@visor/shared/comment-threads/sent-comments';
import type { SentComment, SentTo } from '@visor/shared/comment-threads/sent-comments';

export type ByFolder = Record<string, readonly SentComment[]>;

export type SentState = {
  sent: ByFolder;
  markSent: (folder: string | undefined, comments: readonly CodeComment[], to: SentTo) => void;
  dismissSent: (folder: string, id: string) => void;
  restoreSent: (kept: ByFolder) => void;
};

type SetSent = (change: (state: SentState) => Partial<SentState>) => void;

export const NONE_SENT: readonly SentComment[] = [];

export const createSent = (set: SetSent): SentState => {
  const change = (
    folder: string,
    next: (comments: readonly SentComment[]) => readonly SentComment[],
  ) => set(({ sent }) => ({ sent: { ...sent, [folder]: next(sent[folder] ?? NONE_SENT) } }));

  return {
    sent: {},
    markSent: (folder, comments, to) => {
      if (folder && comments.length) change(folder, (sent) => withSent(sent, comments, to));
    },
    dismissSent: (folder, id) => change(folder, (sent) => withoutSent(sent, id)),
    restoreSent: (kept) => {
      for (const [folder, comments] of Object.entries(kept)) {
        change(folder, (sent) => [...comments, ...sent]);
      }
    },
  };
};
