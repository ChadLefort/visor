import { useNavigate } from '@tanstack/react-router';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { latest } from '@visor/ui/state/persisted';
import { ArrowLeft, Check, Ellipsis, RefreshCw, Workflow, WrapText } from 'lucide-react';
import type * as React from 'react';
import { Button, Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { rerunOf } from '~/web/github/checked-job';
import type { PullJobHeadingProps } from '~/web/github/checked-job';
import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { RerunActions, RerunItems } from '~/web/github/RerunActions';
import { runRoute } from '~/web/github/route-params';

import { checksPreferences } from './preferences';

const focusBack = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

type MobileJobHeadingProps = PullJobHeadingProps & { onBack: () => void };

const JobActionsMenu: React.FC<PullJobHeadingProps> = (props) => (
  <RerunActions {...rerunOf(props)}>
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
              isDisabled={props.refreshing}
              onAction={props.onRefresh}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <Text slot="label">Refresh log</Text>
            </MenuItem>
            <MenuSection aria-label="Re-run workflow">
              <RerunItems {...menu} />
            </MenuSection>
            <JobMenuLinks repository={props.repository} check={props.check} />
            <WrapOption />
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    )}
  </RerunActions>
);

export const BackToJobs: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <Button className="icon-button" aria-label="Back to jobs" onPress={onBack} ref={focusBack}>
    <ArrowLeft size={20} />
  </Button>
);

export const MobileJobHeading: React.FC<MobileJobHeadingProps> = ({ onBack, ...props }) => (
  <header className="checks-mobile-heading">
    <BackToJobs onBack={onBack} />
    <CiStatusIcon state={props.check.state} size={18} />
    <h3 title={props.check.name}>{props.check.name}</h3>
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

const JobMenuLinks: React.FC<Pick<PullJobHeadingProps, 'repository' | 'check'>> = ({
  repository,
  check,
}) => {
  const navigate = useNavigate();

  return (
    <>
      <MenuItem
        id="actions"
        textValue="Actions run"
        onAction={() =>
          void navigate({
            to: '/github/$owner/$repo/actions/runs/$id',
            params: runRoute(repository, check.runId),
          })
        }
      >
        <Workflow size={16} aria-hidden="true" />
        <Text slot="label">Actions run</Text>
      </MenuItem>
      {check.url && (
        <MenuItem
          id="github"
          textValue="GitHub"
          href={check.url}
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
