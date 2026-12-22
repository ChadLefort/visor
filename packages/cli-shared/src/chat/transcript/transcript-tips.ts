import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';
import { currentStop, transcriptRows } from './transcript-rows';
import type { TranscriptRow, TranscriptSource } from './transcript-rows';

const OPEN: Hint[] = [
  { key: 'enter', label: 'Open' },
  { key: 'O', label: 'Open all' },
];

const tipsOf = (row: TranscriptRow | undefined, rows: readonly TranscriptRow[]): Hint[] => {
  if (row?.type === 'carry-on') return [{ key: 'enter', label: 'Carry on' }];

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
) => {
  const rows = transcriptRows(source, folds);

  return tipsOf(currentStop(rows, source.stages, selected.transcript).current, rows);
};
