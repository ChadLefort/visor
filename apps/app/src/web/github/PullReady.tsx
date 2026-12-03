import type { GithubPullDetail } from '@visor/shared/github/github';
import { pullStage, pullState } from '@visor/shared/github/github-stage';
import { pullStatusActions } from '@visor/shared/github/pull-merge';
import type { PullStatusAction } from '@visor/shared/github/pull-merge';
import { Button } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import {
  ChevronDown,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { PullStatePill } from './parts';
import { PULL_STATES } from './stage';
import type { usePullStatus } from './usePullStatus';
import '~/web/runs/assets/toolbar.css';

type PullStatusProps = {
  data: Pick<GithubPullDetail, 'pull'>;
  status: ReturnType<typeof usePullStatus>;
};

const ACTIONS: Record<PullStatusAction, { label: string; icon: LucideIcon }> = {
  ready: { label: 'Mark ready for review', icon: GitPullRequest },
  draft: { label: 'Convert to draft', icon: GitPullRequestDraft },
  close: { label: 'Close pull request', icon: GitPullRequestClosed },
  reopen: { label: 'Reopen pull request', icon: GitPullRequest },
};

export const PullStatusMenu: FC<PullStatusProps> = ({ data, status }) => {
  const { pull } = data;
  const actions = pullStatusActions(pull, pull.editable === true);

  if (!actions.length) return <PullStatePill pull={pull} />;

  const state = pullState(pull);
  const { label, icon: Icon } = PULL_STATES[state];

  return (
    <MenuTrigger>
      <Button
        className="pull-state-pill pull-state-button"
        data-state={state}
        data-stage={pullStage(pull)}
        aria-label={`Status: ${label}. Change status`}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Change pull request status"
        className="run-actions-popover"
        placement="bottom start"
      >
        <Menu className="run-actions-menu" aria-label="Change pull request status">
          {actions.map((action) => {
            const { label: actionLabel, icon: ActionIcon } = ACTIONS[action];

            return (
              <MenuItem key={action} id={action} onAction={() => status.change(action)}>
                <ActionIcon size={16} aria-hidden="true" />
                <Text slot="label">{actionLabel}</Text>
              </MenuItem>
            );
          })}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

export const PullReadyButton: FC<PullStatusProps> = ({ data, status }) => {
  if (!pullStatusActions(data.pull, data.pull.editable === true).includes('ready')) return null;

  return (
    <Button className="button pull-ready-button" onPress={() => status.change('ready')}>
      Mark ready for review
    </Button>
  );
};
