import type { ScrollBoxRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import type { Move } from '@visor/cli-shared/navigation/moves';
import type { Ticket } from '@visor/shared/chats/ticket';
import { REVIEW_RANGE_ERROR } from '@visor/shared/code/review';
import { useRef } from 'react';
import type { RefObject } from 'react';

import { NOTHING_ATTACHED } from '../drafts/attached';
import { useChat } from '../screen/store';
import { useDiffCards } from '../threads/useDiffCards';
import { commentOn, diffLines, linesId } from './diff-lines';
import type { DrawnPieces } from './diff-window';
import { useDiffCursor } from './useDiffCursor';

type ReviewOptions = {
  ticket: Ticket;
  scope: string;
  commit?: string;
  path?: string;
  patch?: string;
  reading: boolean;
  box: RefObject<ScrollBoxRenderable | null>;
};

export const useReview = ({
  ticket,
  scope,
  commit,
  path = '',
  patch = '',
  reading,
  box,
}: ReviewOptions) => {
  const { toast } = useToast();
  const pieces = useRef<DrawnPieces>(new Map());
  const edit = useChat((state) => state.edit);
  const { comments } = useChat((state) => state.attached[ticket.key]) ?? NOTHING_ATTACHED;
  const lines = diffLines(patch);

  const here = comments.filter(
    (comment) =>
      !comment.replyTo &&
      comment.scope === scope &&
      comment.commit === commit &&
      comment.path === path,
  );

  const cards = useDiffCards({ ticket, scope, commit, path, lines, waiting: here, reading });
  const all = [...cards.leftOut, ...cards.placed];
  const cursor = useDiffCursor({ box, pieces, file: path, lines, comments: here, cards: all });

  const comment = () => {
    const on = commentOn(cursor.picked(), lines, { scope, commit, path });

    if (!on) return toast(REVIEW_RANGE_ERROR, 'error');

    cursor.letGo();
    edit({
      what: 'comment',
      id: linesId(on),
      on,
      to: ticket,
      back: { pane: 'transcript' },
    });
  };

  const moves: Move[] = [
    ...(lines.length ? [{ key: 'r', label: 'Comment', run: comment }] : []),
    ...(all.length ? [{ key: 'n', label: 'Next comment', run: cursor.step(1) }] : []),
    ...(comments.length
      ? [
          {
            key: 's',
            label: 'Send review',
            run: () => edit({ what: 'review', back: { pane: 'transcript' } }),
          },
        ]
      : []),
  ];

  return { pieces, cursor, cards, lines, moves };
};
