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

import { RowProject } from '~/web/chats/projects/RowProject';
import { useProjectOf } from '~/web/chats/projects/useProjectOf';
import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { currentRow, useRowPress } from '~/web/conversation-list/row';
import { usePrefetchSnapshot } from '~/web/data/snapshots';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { peeks } from '~/web/peek/subject';

import { useRunPlace } from './instances';
import { useOpenRun } from './useOpenRun';
import type { useRunFold } from './useRunFold';
import './assets/run-fold.css';

type RunFold = ReturnType<typeof useRunFold>;

const DOTS = 5;

const standing = (row: RunFold['rows'][number]) =>
  'here' in row ? runRowStatus(row.here) : runStatus(row.remote);

const RunDots: FC<{ rows: RunFold['rows'] }> = ({ rows }) =>
  rows.length > DOTS ? (
    <>
      <GitFork size={13} aria-hidden="true" />
      <span aria-hidden="true">{rows.length}</span>
    </>
  ) : (
    rows.map((row) => (
      <span
        key={'here' in row ? row.here.key : row.remote.key}
        className={`run-dot status-${standing(row).status}`}
        aria-hidden="true"
      />
    ))
  );

type RunsPillProps = { fold: RunFold; children?: ReactNode };

export const RunsPill: FC<RunsPillProps> = ({ fold, children }) => {
  const { count } = fold;

  return (
    <span className="row-trailing run-fold-end">
      <Button
        className="run-fold-pill"
        aria-label={count === 1 ? '1 run' : `${count} runs`}
        aria-expanded={fold.unfolded}
        onPress={(event) => reflow(event.target.closest('[role="grid"]'), fold.toggle)}
      >
        <RunDots rows={fold.rows} />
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
  provider && !pet && <ProviderIcon provider={provider} size={13} />;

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
  const projectOf = useProjectOf();
  const current = open === run.key;

  return (
    <GridListItem
      id={run.key}
      textValue={`${run.summary}, a run of ${orchestrator.summary}`}
      ref={currentRow(current)}
      className={current ? 'ticket-item run-row selected' : 'ticket-item run-row'}
      {...{ [VIM.item]: true }}
      {...peeks('chat', run.key)}
      {...prefetch}
      onPress={press}
    >
      <ConversationRowContent
        mark={
          <StatusIcon
            status={status}
            label={label}
            pet={{ key: run.key, provider: run.provider }}
          />
        }
        title={run.summary}
      >
        <RunProvider provider={run.provider} pet={Boolean(pet)} />
        <RowProject project={projectOf(run.repository)} />
      </ConversationRowContent>
    </GridListItem>
  );
};

type RemoteRunRowProps = { run: NonNullable<Ticket['runs']>[number]; orchestrator: Orchestrator };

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
      onAction={
        opener.canOpen(run)
          ? () => {
              if (!opener.opening) opener.open(run);
            }
          : undefined
      }
    >
      <ConversationRowContent mark={<StatusIcon status={status} label={label} />} title={run.title}>
        <RunProvider provider={run.provider} />
        <RunPlaceMark instance={instance} />
      </ConversationRowContent>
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
