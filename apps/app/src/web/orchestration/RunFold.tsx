import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { runRowStatus, runStatus, runTitle } from '@visor/shared/workflow/runs';
import { reflow } from '@visor/ui/controls/disclosure-motion';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { useWorkingPet } from '@visor/ui/pets/useWorkingPet';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, GitFork } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button, GridListItem } from 'react-aria-components';

import { currentRow, useRowPress } from '~/web/conversation-list/row';
import { usePrefetchSnapshot } from '~/web/data/snapshots';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';

import { useRunPlace } from './instances';
import { useOpenRun } from './useOpenRun';
import type { useRunFold } from './useRunFold';
import './assets/run-fold.css';

type RunFold = ReturnType<typeof useRunFold>;

type RunsPillProps = { fold: RunFold; lead?: ReactNode; children?: ReactNode };

export const RunsPill: FC<RunsPillProps> = ({ fold, lead, children }) => {
  const { count } = fold;

  return (
    <span className="row-trailing run-fold-end">
      {lead}
      <Button
        className="run-fold-pill"
        aria-label={count === 1 ? '1 run' : `${count} runs`}
        aria-expanded={fold.unfolded}
        onPress={(event) => reflow(event.target.closest('[role="grid"]'), fold.toggle)}
      >
        <GitFork size={13} aria-hidden="true" />
        <span aria-hidden="true">{count}</span>
        <ChevronRight size={13} className="run-fold-chevron" aria-hidden="true" />
      </Button>
      {children}
    </span>
  );
};

type Orchestrator = Pick<Ticket, 'summary'>;

type RunProviderProps = {
  provider?: string;
  pet?: boolean;
};

const RunProvider: FC<RunProviderProps> = ({ provider, pet }) =>
  provider && !pet && <ProviderIcon provider={provider} size={14} />;

const RunPlaceMark: FC<{ instance?: { url: string; name: string } }> = ({ instance }) => {
  const place = useRunPlace(instance);

  return place && <LinkedInstanceMark url={place.url} name={place.name} />;
};

type RunRowProps = {
  run: Ticket;
  orchestrator: Orchestrator;
  open: string;
  onSelect: (key: string) => void;
};

const RunRow: FC<RunRowProps> = ({ run, orchestrator, open, onSelect }) => {
  const press = useRowPress(run.key, onSelect);
  const prefetch = usePrefetchSnapshot(run.key);
  const { status, label } = runRowStatus(run);
  const pet = useWorkingPet(status, run.provider, run.key);
  const current = open === run.key;

  return (
    <GridListItem
      id={run.key}
      textValue={`${run.summary}, a run of ${orchestrator.summary}`}
      ref={currentRow(current)}
      className={current ? 'ticket-item run-row selected' : 'ticket-item run-row'}
      {...{ [VIM.item]: true }}
      {...prefetch}
      onPress={press}
    >
      <StatusIcon status={status} label={label} pet={{ key: run.key, provider: run.provider }} />
      <RunProvider provider={run.provider} pet={Boolean(pet)} />
      <span className="ticket-summary">{run.summary}</span>
      {!worksInVm(run) && <RunPlaceMark />}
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
      <RunProvider provider={run.provider} />
      <span className="ticket-summary">{run.title}</span>
      <RunPlaceMark instance={instance} />
      <InstanceUnanswered name={opener.unanswered} />
    </GridListItem>
  );
};

type RunRowsProps = {
  orchestrator: Orchestrator;
  fold: RunFold;
  onSelect: (key: string) => void;
};

export const RunRows: FC<RunRowsProps> = ({ orchestrator, fold, onSelect }) =>
  fold.unfolded && (
    <>
      {fold.rows.map((row) =>
        'here' in row ? (
          <RunRow
            key={row.here.key}
            run={row.here}
            orchestrator={orchestrator}
            open={fold.open}
            onSelect={onSelect}
          />
        ) : (
          <RemoteRunRow key={row.remote.key} run={row.remote} orchestrator={orchestrator} />
        ),
      )}
    </>
  );
