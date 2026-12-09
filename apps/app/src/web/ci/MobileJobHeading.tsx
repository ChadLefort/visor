import { useNavigate } from '@tanstack/react-router';
import type { CiIdentity, CiJob, CiRun } from '@visor/shared/ci/view';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { latest } from '@visor/ui/state/persisted';
import { ArrowLeft, Check, Ellipsis, RefreshCw, Workflow, WrapText } from 'lucide-react';
import type * as React from 'react';
import { Button, Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { RerunActions, RerunItems } from '~/web/github/RerunActions';
import { runRoute } from '~/web/github/route-params';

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
    {(menu) => (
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
              <RerunItems {...menu} />
            </MenuSection>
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

  return (
    <>
      <MenuItem
        id="actions"
        textValue="Actions run"
        onAction={() =>
          void navigate({
            to: '/github/$owner/$repo/actions/runs/$id',
            params: runRoute(repository, runId),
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
