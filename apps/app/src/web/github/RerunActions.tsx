import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, Play, RotateCcw } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { github, pullsOptions, repositoryParam, runOptions, runsOptions } from './queries';
import '@/web/runs/assets/toolbar.css';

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
    retry: false,
    mutationFn: (mode: Rerun) => {
      if (mode === 'job') {
        if (!job) throw new Error('Choose a job to re-run.');

        return call(
          github.jobs[':owner'][':name'][':id'].rerun.$post({
            param: { ...repositoryParam(repository), id: String(job.id) },
          }),
        );
      }

      return call(
        github.runs[':owner'][':name'][':id'].rerun.$post({
          param: { ...repositoryParam(repository), id: String(runId) },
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
          ['github', 'log', repository],
          ['github', 'pull', repository],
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

const RerunMenu: FC<RerunMenuProps> = ({ disabled, failed, job, onChoose }) => (
  <MenuTrigger>
    <Button className="button button-quiet" isDisabled={disabled}>
      <Play size={16} aria-hidden="true" />
      Re-run
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <ResponsivePopover
      title="Re-run workflow"
      className="run-actions-popover"
      placement="bottom end"
    >
      <RerunOptions failed={failed} job={job} onChoose={onChoose} />
    </ResponsivePopover>
  </MenuTrigger>
);

const RerunOptions: FC<Omit<RerunMenuProps, 'disabled'>> = ({ failed, job, onChoose }) => (
  <Menu
    className="run-actions-menu"
    aria-label="Re-run workflow"
    onAction={(key) => onChoose(key === 'job' ? 'job' : key === 'failed' ? 'failed' : 'all')}
  >
    <MenuItem id="failed" textValue="Re-run failed jobs" isDisabled={!failed}>
      <RotateCcw size={16} aria-hidden="true" />
      <Text slot="label">Re-run failed jobs</Text>
    </MenuItem>
    {job && (
      <MenuItem id="job" textValue="Re-run this job">
        <RotateCcw size={16} aria-hidden="true" />
        <Text slot="label">Re-run this job</Text>
      </MenuItem>
    )}
    <MenuItem id="all" textValue="Re-run all jobs">
      <RotateCcw size={16} aria-hidden="true" />
      <Text slot="label">Re-run all jobs</Text>
    </MenuItem>
  </Menu>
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
        // The title names the job; the button stays short enough for a phone.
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
