import type { DiffRenderable, ScrollBoxRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import { REVIEW_RANGE_ERROR } from '@visor/shared/code/review';
import { useRef } from 'react';
import type { RefObject } from 'react';

import { NOTHING_ATTACHED } from '../attached/attached';
import type { Move } from '../keys/moves';
import { useChat } from '../screen/store';
import { commentOn, diffLines } from './diff-lines';
import { useDiffCursor } from './useDiffCursor';

type ReviewOptions = {
  chat: string;
  scope: string;
  path?: string;
  patch?: string;
  box: RefObject<ScrollBoxRenderable | null>;
};

export const useReview = ({ chat, scope, path = '', patch = '', box }: ReviewOptions) => {
  const { toast } = useToast();
  const diff = useRef<DiffRenderable>(null);
  const edit = useChat((state) => state.edit);
  const { comments } = useChat((state) => state.attached[chat]) ?? NOTHING_ATTACHED;
  const lines = diffLines(patch);

  const cursor = useDiffCursor({
    box,
    diff,
    file: path,
    lines,
    comments: comments.filter((comment) => comment.scope === scope && comment.path === path),
  });

  const comment = () => {
    const on = commentOn(cursor.picked(), lines, { scope, path });

    if (!on) return toast(REVIEW_RANGE_ERROR, 'error');

    cursor.letGo();
    edit({ what: 'comment', id: on.id, on, back: { pane: 'transcript' } });
  };

  const moves = {
    pick: { key: 'v', label: 'Pick lines', run: cursor.pick },
    comment: { key: 'r', label: 'Comment', run: comment },
  } satisfies Record<string, Move>;

  return { diff, cursor, moves: lines.length ? moves : undefined };
};
