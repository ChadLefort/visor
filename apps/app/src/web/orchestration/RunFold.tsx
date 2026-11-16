import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { StatusIcon } from '@visor/ui/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, GitFork } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { GridListItem } from 'react-aria-components';

import { ProjectIcon } from '@/web/chats/projects/ProjectIcon';
import { useProjectOf } from '@/web/chats/projects/useProjectOf';
import { currentRow, useRowPress } from '@/web/conversation-list/row';
import { usePrefetchSnapshot } from '@/web/data/snapshots';

import { runRowStatus } from './runs';
import type { useRunFold } from './useRunFold';
import './assets/run-fold.css';

type RunFold = ReturnType<typeof useRunFold>;

type RunsPillProps = { fold: RunFold; children?: ReactNode };

/** The orchestrator row's end: how many runs it has, which shows or folds them. */
export const RunsPill: FC<RunsPillProps> = ({ fold, children }) => {
  const count = fold.runs.length;

  return (
    <span className="row-trailing run-fold-end">
      <Button
        className="run-fold-pill"
        aria-label={count === 1 ? '1 run' : `${count} runs`}
        aria-expanded={fold.unfolded}
        onPress={fold.toggle}
      >
        <GitFork size={13} aria-hidden="true" />
        <span aria-hidden="true">{count}</span>
        <ChevronRight size={13} className="run-fold-chevron" aria-hidden="true" />
      </Button>
      {children}
    </span>
  );
};

type RunRowProps = {
  run: Ticket;
  orchestrator: Ticket;
  open: string;
  onSelect: (key: string) => void;
};

// A real row of the list, right after its orchestrator's, so the arrows, j and k walk through it.
const RunRow: FC<RunRowProps> = ({ run, orchestrator, open, onSelect }) => {
  const press = useRowPress(run.key, onSelect);
  const prefetch = usePrefetchSnapshot(run.key);
  const projectOf = useProjectOf();
  const elsewhere = run.repository !== orchestrator.repository;
  const project = elsewhere ? projectOf(run.repository) : undefined;
  const { status, label } = runRowStatus(run);
  const current = open === run.key;

  return (
    <GridListItem
      id={run.key}
      textValue={`${run.summary}, a run of ${orchestrator.summary}${project ? `, in ${project.name}` : ''}`}
      ref={currentRow(current)}
      className={current ? 'ticket-item run-row selected' : 'ticket-item run-row'}
      {...{ [VIM.item]: true }}
      {...prefetch}
      onPress={press}
    >
      <StatusIcon status={status} label={label} pet={{ key: run.key, provider: run.provider }} />
      {project && (
        <span className="run-row-project" role="img" aria-label={project.name} title={project.name}>
          <ProjectIcon project={project} size={14} />
        </span>
      )}
      <span className="ticket-summary">{run.summary}</span>
    </GridListItem>
  );
};

type RunRowsProps = { orchestrator: Ticket; fold: RunFold; onSelect: (key: string) => void };

/** The runs under their orchestrator's row, while they show. */
export const RunRows: FC<RunRowsProps> = ({ orchestrator, fold, onSelect }) =>
  fold.unfolded &&
  fold.runs.map((run) => (
    <RunRow
      key={run.key}
      run={run}
      orchestrator={orchestrator}
      open={fold.open}
      onSelect={onSelect}
    />
  ));
