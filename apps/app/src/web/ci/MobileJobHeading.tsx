import { useNavigate } from '@tanstack/react-router';
import type { CiIdentity, CiJob, CiRun } from '@visor/shared/ci/view';
import { Button } from '@visor/ui/controls/controls';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { latest } from '@visor/ui/state/persisted';
import { ArrowLeft, Check, Ellipsis, RefreshCw, RotateCcw, Workflow, WrapText } from 'lucide-react';
import type * as React from 'react';
import { Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { RerunActions } from '~/web/github/RerunActions';

import { checksPreferences } from './preferences';

const focusBack = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

type MobileJobHeadingProps = {
  identity: CiIdentity;
  run: CiRun;
  job: CiJob;
  refreshing: boolean;
  onRefresh: () => void;
  onRerun: () => void;
  onBack: () => void;
};

type RerunMenuSectionProps = {
  disabled: boolean;
  failed: boolean;
  onChoose: (scope: 'job' | 'failed' | 'all') => void;
};

const RerunMenuSection: React.FC<RerunMenuSectionProps> = ({ disabled, failed, onChoose }) => (
  <MenuSection aria-label="Re-run workflow">
    <MenuItem
      id="job"
      textValue="Re-run this job"
      isDisabled={disabled}
      onAction={() => onChoose('job')}
    >
      <RotateCcw size={16} aria-hidden="true" />
      <Text slot="label">Re-run this job</Text>
    </MenuItem>
    <MenuItem
      id="failed"
      textValue="Re-run failed jobs"
      isDisabled={disabled || !failed}
      onAction={() => onChoose('failed')}
    >
      <RotateCcw size={16} aria-hidden="true" />
      <Text slot="label">Re-run failed jobs</Text>
    </MenuItem>
    <MenuItem
      id="all"
      textValue="Re-run all jobs"
      isDisabled={disabled}
      onAction={() => onChoose('all')}
    >
      <RotateCcw size={16} aria-hidden="true" />
      <Text slot="label">Re-run all jobs</Text>
    </MenuItem>
  </MenuSection>
);

type JobActionsMenuProps = Omit<MobileJobHeadingProps, 'onBack'>;

const JobActionsMenu: React.FC<JobActionsMenuProps> = ({
  identity,
  run,
  job,
  refreshing,
  onRefresh,
  onRerun,
}) => (
  <RerunActions
    repository={identity.repo}
    runId={run.id}
    runName={run.name || 'Workflow'}
    running={!run.finished}
    failed={run.state === 'failed' || job.state === 'failed'}
    job={{ id: job.id, name: job.name }}
    onRerun={onRerun}
  >
    {({ disabled, failed, onChoose }) => (
      <MenuTrigger>
        <Button className="icon-button" aria-label="Job actions">
          <Ellipsis size={20} />
        </Button>
        <ResponsivePopover
          title="Job actions"
          className="run-actions-popover"
          placement="bottom end"
        >
          <Menu className="run-actions-menu checks-job-menu" aria-label="Job actions">
            <MenuItem
              id="refresh"
              textValue="Refresh log"
              isDisabled={refreshing}
              onAction={onRefresh}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <Text slot="label">Refresh log</Text>
            </MenuItem>
            <RerunMenuSection disabled={disabled} failed={failed} onChoose={onChoose} />
            <JobMenuLinks repository={identity.repo} runId={run.id} link={job.link} />
            <WrapOption />
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    )}
  </RerunActions>
);

export const MobileJobHeading: React.FC<MobileJobHeadingProps> = ({ onBack, ...props }) => (
  <header className="checks-mobile-heading">
    <Button className="icon-button" aria-label="Back to jobs" onPress={onBack} ref={focusBack}>
      <ArrowLeft size={20} />
    </Button>
    <CiStatusIcon state={props.job.state} size={18} />
    <h3 title={props.job.name}>{props.job.name}</h3>
    <JobActionsMenu {...props} />
  </header>
);

const WrapOption: React.FC = () => {
  const wrap = useStore(checksPreferences, (state) => state.wrap);

  return (
    <MenuSection
      selectionMode="multiple"
      selectedKeys={wrap ? ['wrap'] : []}
      onSelectionChange={() =>
        checksPreferences.setState({ wrap: !latest(checksPreferences).wrap })
      }
    >
      <MenuItem id="wrap" textValue="Wrap lines">
        {wrap ? <Check size={16} aria-hidden="true" /> : <WrapText size={16} aria-hidden="true" />}
        <Text slot="label">Wrap lines</Text>
      </MenuItem>
    </MenuSection>
  );
};

type JobMenuLinksProps = { repository: string; runId: number; link: CiJob['link'] };

const JobMenuLinks: React.FC<JobMenuLinksProps> = ({ repository, runId, link }) => {
  const navigate = useNavigate();
  const [owner = '', repo = ''] = repository.split('/');

  return (
    <>
      <MenuItem
        id="actions"
        textValue="Actions run"
        onAction={() =>
          void navigate({
            to: '/github/$owner/$repo/actions/runs/$id',
            params: { owner, repo, id: String(runId) },
          })
        }
      >
        <Workflow size={16} aria-hidden="true" />
        <Text slot="label">Actions run</Text>
      </MenuItem>
      {link.state === 'available' && (
        <MenuItem
          id="github"
          textValue="GitHub"
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <GithubIcon size={16} />
          <Text slot="label">GitHub</Text>
        </MenuItem>
      )}
    </>
  );
};
