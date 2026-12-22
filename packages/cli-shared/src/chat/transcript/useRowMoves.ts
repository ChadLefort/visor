import { useRetryHandOff } from '../cards/useOpenCard';
import type { PaneMove } from '../keys/moves';
import { quotable } from '../quote/quotable';
import { useQuote } from '../quote/useQuote';
import { useChatStore } from '../screen/store';
import { foldsForAll } from './transcript-rows';
import type { TranscriptRow } from './transcript-rows';
import { useFix, useRowOpens } from './useRowOpens';
import type { RowOpensOptions } from './useRowOpens';
import { useStopCommand } from './useStopCommand';

const carriesOn = (row: TranscriptRow, rows: readonly TranscriptRow[]) => {
  const run = row.type === 'message' ? row.message.run?.key : undefined;
  const carry = rows.find((each) => each.type === 'carry-on' && (each === row || each.run === run));

  return carry?.type === 'carry-on' ? carry.run : undefined;
};

const useOwnMoves = (rows: readonly TranscriptRow[]) => {
  const store = useChatStore();
  const fix = useFix();
  const retry = useRetryHandOff();

  return (row: TranscriptRow): PaneMove[] => {
    if (row.type === 'tool') {
      const full = () => store.getState().open('output', row.id);

      return [{ key: 'v', label: 'Full screen', run: full }];
    }

    if (row.type === 'finding') {
      return [{ key: 'f', label: 'Fix the ticked ones', run: () => fix(row.fix) }];
    }

    if (row.type === 'fix') return [{ key: 'f', run: () => fix(row.fix) }];

    if (row.type === 'card' && row.card.kind === 'failed' && row.card.handOff.model) {
      const { id } = row.card.handOff;

      return [{ key: 'm', label: 'Use its default model', run: () => retry(id, true) }];
    }

    const run = carriesOn(row, rows);
    const carryOn = () => store.getState().open('carry-on', run);

    if (!run) return [];

    return [{ key: 'c', label: row.type === 'carry-on' ? undefined : 'Carry on', run: carryOn }];
  };
};

export const useRowMoves = (options: RowOpensOptions) => {
  const { rows, source } = options;
  const store = useChatStore();
  const opensOf = useRowOpens(options);
  const quote = useQuote();
  const stopOf = useStopCommand();
  const ownMoves = useOwnMoves(rows);

  const activate = (row: TranscriptRow) => {
    const { focus, select } = store.getState();

    focus('transcript');
    select('transcript', row.id);
    opensOf(row)?.run();
  };

  const openAll = () => store.getState().fold(foldsForAll(rows));

  const movesOf = (row: TranscriptRow): PaneMove[] => {
    const opens = opensOf(row);
    const stop = stopOf(row);
    const quotes = row.type === 'message' && quotable(row.message);

    return [
      ...(stop ? [stop] : []),
      ...(source.quotes
        ? [{ key: 'r', label: quotes ? 'Quote' : undefined, run: () => quote(row) }]
        : []),
      ...(opens ? [{ key: 'enter', label: opens.label, run: () => activate(row) }] : []),
      { key: 'O', label: opens?.withAll ? 'Open all' : undefined, run: openAll },
      ...ownMoves(row),
    ];
  };

  return { activate, movesOf, stopOf };
};
