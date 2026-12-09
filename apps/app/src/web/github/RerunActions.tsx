import { useMutation, useQueryClient } from '@tanstack/react-query';
import { splitRepository } from '@visor/shared/github/github';
import { call } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { github, GITHUB_KEYS, pullsOptions, runOptions, runsOptions } from './queries';
import '~/web/runs/assets/toolbar.css';

type Rerun = 'job' | 'failed' | 'all';

type RerunActionsProps = {
  repository: string;
  runId: number;
  runName: string;
  running: boolean;
  failed: boolean;
  job?: { id: number; name: string };
  onRerun?: () => void | Promise<void>;
  children?: (menu: RerunMenuProps) => ReactNode;
};

const useRerun = (
  {
    repository,
    runId,
    job,
    onRerun,
  }: Pick<RerunActionsProps, 'repository' | 'runId' | 'job' | 'onRerun'>,
  onStarted: () => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (mode: Rerun) => {
      if (mode === 'job') {
        if (!job) throw new Error('Choose a job to re-run.');

        return call(
          github.jobs[':owner'][':name'][':id'].rerun.$post({
            param: { ...splitRepository(repository), id: String(job.id) },
          }),
        );
      }

      return call(
        github.runs[':owner'][':name'][':id'].rerun.$post({
          param: { ...splitRepository(repository), id: String(runId) },
          json: { mode },
        }),
      );
    },
    onSuccess: async () => {
      onStarted();
      await onRerun?.();
      await Promise.all(
        [
          runOptions(repository, runId).queryKey,
          [...GITHUB_KEYS.log, repository],
          [...GITHUB_KEYS.pull, repository],
          pullsOptions.queryKey,
          runsOptions.queryKey,
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
};

type RerunMenuProps = Pick<RerunActionsProps, 'failed' | 'job'> & {
  disabled: boolean;
  onChoose: (mode: Rerun) => void;
};

const RERUN_LABELS: Record<Rerun, string> = {
  job: 'Re-run this job',
  failed: 'Re-run failed jobs',
  all: 'Re-run all jobs',
};

type RerunItemProps = Pick<RerunMenuProps, 'disabled' | 'onChoose'> & { mode: Rerun };

const RerunItem: FC<RerunItemProps> = ({ mode, disabled, onChoose }) => (
  <MenuItem
    id={mode}
    textValue={RERUN_LABELS[mode]}
    isDisabled={disabled}
    onAction={() => onChoose(mode)}
  >
    <RotateCcw size={16} aria-hidden="true" />
    <Text slot="label">{RERUN_LABELS[mode]}</Text>
  </MenuItem>
);

export const RerunItems: FC<RerunMenuProps> = ({ disabled, failed, job, onChoose }) => (
  <>
    {job && <RerunItem mode="job" disabled={disabled} onChoose={onChoose} />}
    <RerunItem mode="failed" disabled={disabled || !failed} onChoose={onChoose} />
    <RerunItem mode="all" disabled={disabled} onChoose={onChoose} />
  </>
);

const RerunMenu: FC<RerunMenuProps> = (menu) => (
  <MenuTrigger>
    <Button className="button button-quiet" isDisabled={menu.disabled}>
      <Play size={16} aria-hidden="true" />
      Re-run
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <ResponsivePopover
      title="Re-run workflow"
      className="run-actions-popover"
      placement="bottom end"
    >
      <Menu className="run-actions-menu" aria-label="Re-run workflow">
        <RerunItems {...menu} />
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);

export const RerunActions: FC<RerunActionsProps> = ({
  repository,
  runId,
  runName,
  running,
  failed,
  job,
  onRerun,
  children,
}) => {
  const [choice, setChoice] = useState<Rerun>();
  const rerun = useRerun({ repository, runId, job, onRerun }, () => setChoice(undefined));

  const ask = (mode: Rerun) => {
    rerun.reset();
    setChoice(mode);
  };

  const disabled = running || rerun.isPending;

  const label =
    choice === 'job'
      ? 'Re-run job'
      : choice === 'failed'
        ? 'Re-run failed jobs'
        : 'Re-run all jobs';

  return (
    <>
      {children ? (
        children({ disabled, failed, job, onChoose: ask })
      ) : (
        <RerunMenu disabled={disabled} failed={failed} job={job} onChoose={ask} />
      )}
      <ConfirmDialog
        isOpen={choice !== undefined}
        onOpenChange={(open) => {
          if (!open) setChoice(undefined);
        }}
        title={choice === 'job' ? `Re-run ${job?.name}?` : `${label}?`}
        confirmLabel={label}
        pendingLabel="Starting…"
        pending={rerun.isPending}
        confirmDisabled={running}
        error={rerun.error}
        tone="primary"
        onConfirm={() => {
          if (choice) rerun.mutate(choice);
        }}
      >
        <p>
          {choice === 'job'
            ? 'GitHub runs this job again on the same commit, along with any jobs that depend on it.'
            : `GitHub starts a new attempt of ${runName} on the same commit, ${choice === 'failed' ? 'rerunning failed jobs and their dependents' : 'including all jobs'}.`}{' '}
          This uses the repository's Actions minutes.
        </p>
      </ConfirmDialog>
    </>
  );
};
