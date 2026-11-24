import type { FileDiffMetadata } from '@pierre/diffs';
import type { DiffScope } from '@visor/shared/types';
import { useEffect, useEffectEvent } from 'react';

import { type DiffComments, diffThreads, markedThreads } from './comment-diff-threads';
import type { PhoneDiff } from './phone-diff';

type DiffState = {
  folder: string | undefined;
  scope: DiffScope;
  files: readonly FileDiffMetadata[];
  /** Why the server can't make this comparison, when it can't. */
  unavailable: string | undefined;
  comments: DiffComments;
  setScope: (scope: DiffScope) => void;
  refetch: () => Promise<unknown>;
};

/** The comments placed on the diff's lines, as cards or, when the iPhone app hosts the diff, as markers. */
export const useDiffThreads = (phone: PhoneDiff | undefined, state: DiffState) => {
  const { folder, scope, files, unavailable, comments, setScope, refetch } = state;
  const refresh = useEffectEvent(() => refetch());

  useEffect(
    () => phone?.handle({ scope: (next) => setScope(next), refresh: () => refresh() }),
    [phone, setScope],
  );

  useEffect(() => phone?.show(scope, files, unavailable), [phone, scope, files, unavailable]);

  useEffect(() => {
    if (folder) phone?.showComments(folder, comments);
  }, [phone, folder, comments]);

  return phone ? markedThreads(comments) : diffThreads(folder, comments);
};
