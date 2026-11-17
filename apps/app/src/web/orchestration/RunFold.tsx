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
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '@/web/instances/LinkedInstanceMark';

import { runRowStatus, runStatus, runTitle } from './runs';
import { useOpenRun } from './useOpenRun';
import type { useRunFold } from './useRunFold';
import './assets/run-fold.css';

type RunFold = ReturnType<typeof useRunFold>;

type RunsPillProps = { fold: RunFold; lead?: ReactNode; children?: ReactNode };

/**
 * The orchestrator row's end: how many runs it has, which shows or folds them, after `lead`, like
 * the mark of the instance the row is on.
 */
export const RunsPill: FC<RunsPillProps> = ({ fold, lead, children }) => {
  const { count } = fold;

  return (
    <span className="row-trailing run-fold-end">
      {lead}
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

type Orchestrator = Pick<Ticket, 'summary' | 'repository'>;

type RunRowProps = {
  run: Ticket;
  orchestrator: Orchestrator;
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

type RemoteRunRowProps = { run: NonNullable<Ticket['runs']>[number]; orchestrator: Orchestrator };

/**
 * A run on another instance: not a conversation here, so it takes no pick and no bulk action, and
 * pressing it opens it on its instance once it has started there.
 */
const RemoteRunRow: FC<RemoteRunRowProps> = ({ run, orchestrator }) => {
  const opener = useOpenRun();
  const { status, label } = runStatus(run);
  const instance = run.instance;

  return (
    <GridListItem
      id={`run:${run.key}`}
      textValue={`${runTitle(run)}, a run of ${orchestrator.summary}`}
      className="ticket-item run-row run-row-remote"
      {...{ [VIM.item]: true }}
      isDisabled
      // A run on an instance that isn't linked here opens nowhere.
      onAction={
        opener.canOpen(run)
          ? () => {
              if (!opener.opening) opener.open(run);
            }
          : undefined
      }
    >
      <StatusIcon status={status} label={label} />
      <span className="ticket-summary">{run.title}</span>
      {instance && <LinkedInstanceMark url={instance.url} name={instance.name} />}
      <InstanceUnanswered name={opener.unanswered} />
    </GridListItem>
  );
};

type RunRowsProps = {
  orchestrator: Orchestrator;
  fold: RunFold;
  onSelect: (key: string) => void;
};

/** The runs under their orchestrator's row while they show, those here first. */
export const RunRows: FC<RunRowsProps> = ({ orchestrator, fold, onSelect }) =>
  fold.unfolded && (
    <>
      {fold.runs.map((run) => (
        <RunRow
          key={run.key}
          run={run}
          orchestrator={orchestrator}
          open={fold.open}
          onSelect={onSelect}
        />
      ))}
      {fold.remote.map((run) => (
        <RemoteRunRow key={run.key} run={run} orchestrator={orchestrator} />
      ))}
    </>
  );
