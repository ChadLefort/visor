import type { LineCursor } from '../screen/line-cursor';
import { within } from './diff-window';

type Placed = { id: string; at?: number };

export const pickedLines = <Card extends Placed>(
  cursor: LineCursor | undefined,
  { file, count, cards }: { file: string; count: number; cards: readonly Card[] },
) => {
  const here = cursor?.file === file ? cursor : undefined;
  const card = cards.find(({ id }) => id === here?.card);
  const at = within(0, here?.at ?? card?.at ?? 0, count - 1);
  const from = here?.from === undefined ? undefined : within(0, here.from, count - 1);

  return {
    at,
    from,
    card: card ?? cards.find((placed) => placed.at === at),
    first: Math.min(at, from ?? at),
    last: Math.max(at, from ?? at),
  };
};
