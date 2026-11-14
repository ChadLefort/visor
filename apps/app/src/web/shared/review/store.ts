import type { CodeComment } from '@visor/shared/code/comments';
import { hasFields, isRecordOf, isStringList, persistedStore } from '@visor/ui/state/persisted';

/** `head`: for a pull request, the commit its comments were written against. */
export type ReviewDraft = { note: string; comments: CodeComment[]; head?: string };

/** What a review keeps on this device until it's sent. */
type Review = {
  /** The changes marked viewed, by `fileFingerprint`, so a changed file shows again. */
  viewed: string[];
  /** Draft comments per ticket or pull request. An emptied one goes, so sent ones leave nothing. */
  drafts: Record<string, ReviewDraft>;
};

const MAX_VIEWED = 2000;

const isDraft = (value: unknown): value is ReviewDraft =>
  typeof value === 'object' &&
  value !== null &&
  'note' in value &&
  typeof value.note === 'string' &&
  'comments' in value &&
  Array.isArray(value.comments) &&
  (!('head' in value) || value.head === undefined || typeof value.head === 'string');

export const review = persistedStore<Review>({
  key: 'visor:review:state',
  defaults: { viewed: [], drafts: {} },
  accept: (value): value is Review =>
    hasFields<Review>(value, {
      viewed: isStringList,
      drafts: (field) => isRecordOf(field, isDraft),
    }),
});

export const readViewed = () => review.getState().viewed;

export const saveViewed = (files: Iterable<string>) =>
  review.setState({ viewed: [...files].slice(-MAX_VIEWED) });
