import { useNavigate } from '@tanstack/react-router';
import type { CiIdentity, CiJob, CiRun } from '@visor/shared/ci/view';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { latest } from '@visor/ui/state/persisted';
import { ArrowLeft, Check, Ellipsis, RefreshCw, RotateCcw, Workflow, WrapText } from 'lucide-react';
import type * as React from 'react';
import { Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { CiStatusIcon } from '@/web/github/CiStatusIcon';
import { RerunActions } from '@/web/github/RerunActions';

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

export const MobileJobHeading: React.FC<MobileJobHeadingProps> = ({
  identity,
  run,
  job,
  refreshing,
  onRefresh,
  onRerun,
  onBack,
}) => (
  <header className="checks-mobile-heading">
    <Button className="icon-button" aria-label="Back to jobs" onPress={onBack} ref={focusBack}>
      <ArrowLeft size={20} />
    </Button>
    <CiStatusIcon state={job.state} size={18} />
    <h3 title={job.name}>{job.name}</h3>
    <RerunActions
      repository={identity.repo}
      runId={run.id}
      runName={run.name || 'Workflow'}
      running={!run.finished}
      failed={run.state === 'failed' || job.state === 'failed'}
      job={{ id: job.id, name: job.name }}
      onRerun={onRerun}
    >
      {({ disabled, ...options }) => (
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
              <MenuSection aria-label="Re-run workflow">
                <MenuItem
                  id="job"
                  textValue="Re-run this job"
                  isDisabled={disabled}
                  onAction={() => options.onChoose('job')}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <Text slot="label">Re-run this job</Text>
                </MenuItem>
                <MenuItem
                  id="failed"
                  textValue="Re-run failed jobs"
                  isDisabled={disabled || !options.failed}
                  onAction={() => options.onChoose('failed')}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <Text slot="label">Re-run failed jobs</Text>
                </MenuItem>
                <MenuItem
                  id="all"
                  textValue="Re-run all jobs"
                  isDisabled={disabled}
                  onAction={() => options.onChoose('all')}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <Text slot="label">Re-run all jobs</Text>
                </MenuItem>
              </MenuSection>
              <JobMenuLinks repository={identity.repo} runId={run.id} link={job.link} />
              <WrapOption />
            </Menu>
          </ResponsivePopover>
        </MenuTrigger>
      )}
    </RerunActions>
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
