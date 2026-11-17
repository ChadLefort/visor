import type { Ticket } from '@visor/shared/types';
import type { FC } from 'react';

import { RunRows, RunsPill } from './RunFold';
import { useLinkedRunFold } from './useRunFold';

type LinkedRunFoldProps = {
  /** The key the owner's choice to show its runs is kept by. */
  fold: string;
  orchestrator: Pick<Ticket, 'key' | 'summary' | 'runs'> & { instance: { url: string } };
};

/** The pill at the end of an orchestrator's row from another instance. */
export const LinkedRunsPill: FC<LinkedRunFoldProps> = ({ fold, orchestrator }) => (
  <RunsPill fold={useLinkedRunFold(fold, orchestrator)} />
);

type LinkedRunRowsProps = LinkedRunFoldProps & { onSelect: (key: string) => void };

/** Its runs under its row while they show. */
export const LinkedRunRows: FC<LinkedRunRowsProps> = ({ fold, orchestrator, onSelect }) => (
  <RunRows
    orchestrator={orchestrator}
    fold={useLinkedRunFold(fold, orchestrator)}
    onSelect={onSelect}
  />
);
