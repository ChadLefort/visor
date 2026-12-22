import { Patch } from '@visor/cli-shared/code/Patch';
import { useHex } from '@visor/cli-shared/theme/colors';
import { Fragment } from 'react';

import { useChat } from '../screen/store';
import { CommentCard } from '../threads/CommentCard';
import type { DiffCard } from '../threads/diff-cards';
import { patchPieces } from './patch-pieces';
import type { useReview } from './useReview';

type Review = ReturnType<typeof useReview>;

type CardsProps = Pick<Review, 'cursor'> & { cards: readonly DiffCard[] };

const Cards = ({ cards, cursor }: CardsProps) => {
  const lit = useChat(cursor.cardIn);

  return cards.map((card) => (
    <CommentCard
      key={card.id}
      card={card}
      lit={card.id === lit?.id}
      onSelect={() => cursor.choose(card)}
      onPlaced={cursor.arrived(card.id)}
    />
  ));
};

export const LeftOutCards = ({ cards, cursor }: CardsProps) => {
  const hex = useHex();

  return (
    cards.length > 0 && (
      <box flexDirection="column" flexShrink={0} marginBottom={1}>
        <text fg={hex.muted} paddingX={1}>
          On lines this diff doesn’t show
        </text>
        <Cards cards={cards} cursor={cursor} />
      </box>
    )
  );
};

type ReviewedPatchProps = Pick<Review, 'pieces' | 'cursor' | 'lines'> & {
  cards: readonly (DiffCard & { at: number })[];
  path: string;
  patch: string;
};

export const ReviewedPatch = ({
  path,
  patch,
  pieces,
  cursor,
  lines,
  cards,
}: ReviewedPatchProps) => {
  const focus = useChat((state) => state.focus);
  const digits = Math.max(1, ...lines.map((line) => String(line.new ?? line.old).length));

  return (
    <box
      flexDirection="column"
      onMouseDown={({ y }) => {
        focus('transcript');
        cursor.pressAt(y);
      }}
      onMouseDrag={({ y }) => cursor.dragTo(y)}
    >
      {patchPieces({ path, patch, lines, after: cards.map(({ at }) => at) }).map((piece) => (
        <Fragment key={piece.start}>
          <Patch
            patch={piece.patch}
            path={path}
            digits={digits}
            ref={(diff) => {
              if (diff) pieces.current.set(piece.start, diff);

              return () => {
                pieces.current.delete(piece.start);
              };
            }}
          />
          <Cards cards={cards.filter(({ at }) => at === piece.end - 1)} cursor={cursor} />
        </Fragment>
      ))}
    </box>
  );
};
