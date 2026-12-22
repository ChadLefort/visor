import { cardOpens } from '../cards/cards';
import type { Card } from '../cards/cards';
import { messageLinks } from '../links/message-links';
import { quotable } from '../quote/quotable';
import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';
import { currentStop, messageOpens, transcriptRows } from './transcript-rows';
import type { TranscriptRow, TranscriptSource } from './transcript-rows';

const OPEN: Hint[] = [
  { key: 'enter', label: 'Open' },
  { key: 'O', label: 'Open all' },
];

const cardTips = (card: Card): Hint[] => {
  if (!cardOpens(card)) return [];

  if (card.kind === 'failed') {
    return [
      { key: 'enter', label: 'Try again' },
      ...(card.handOff.model ? [{ key: 'm', label: 'Use its default model' }] : []),
    ];
  }

  return [{ key: 'enter', label: 'Open' }];
};

type Quote = (row: TranscriptRow) => void;

const tipsOf = (
  row: TranscriptRow | undefined,
  rows: readonly TranscriptRow[],
  { stages }: TranscriptSource,
  quote: Quote,
): Hint[] => {
  if (row?.type === 'card') return cardTips(row.card);

  if (row?.type === 'tool') return [...OPEN, { key: 'v', label: 'Full screen' }];

  if (row?.type === 'message' && quotable(row.message)) {
    return [
      { key: 'r', label: 'Quote', run: () => quote(row) },
      ...(messageOpens(row.message, stages) ? OPEN : []),
    ];
  }

  if (row?.type === 'carry-on') return [{ key: 'enter', label: 'Carry on' }];

  if (row?.type === 'image') return [{ key: 'enter', label: 'Open image' }];

  if (row?.type === 'fix') return [{ key: 'enter', label: row.label }];

  if (row?.type === 'finding') {
    return [
      { key: 'enter', label: 'Tick' },
      { key: 'f', label: 'Fix the ticked ones' },
    ];
  }

  const run = row?.type === 'message' ? row.message.run?.key : undefined;

  if (!run) return OPEN;

  return [
    { key: 'enter', label: 'Open this run' },
    ...(rows.some((each) => each.type === 'carry-on' && each.run === run)
      ? [{ key: 'c', label: 'Carry on' }]
      : []),
  ];
};

export const transcriptTips = (
  source: TranscriptSource,
  { folds, selected }: Pick<ChatState, 'folds' | 'selected'>,
  quote: Quote,
) => {
  const rows = transcriptRows(source, folds);

  return [
    ...tipsOf(currentStop(rows, source, selected.transcript).current, rows, source, quote),
    ...(messageLinks(source.messages).length ? [{ key: 'b', label: 'Links' }] : []),
  ];
};
