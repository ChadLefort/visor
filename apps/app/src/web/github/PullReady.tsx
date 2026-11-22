import type { GithubPull, GithubPullDetail } from '@visor/shared/github';
import { pullStage, pullState } from '@visor/shared/github-stage';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import {
  ChevronDown,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon,
} from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { PullStatePill } from './parts';
import { PULL_STATES } from './stage';
import type { PullStatusAction, usePullStatus } from './usePullStatus';
import '@/web/runs/assets/toolbar.css';

type PullStatusProps = {
  data: Pick<GithubPullDetail, 'pull' | 'editable'>;
  status: ReturnType<typeof usePullStatus>;
};

const ACTIONS: Record<PullStatusAction, { label: string; icon: LucideIcon }> = {
  ready: { label: 'Mark ready for review', icon: GitPullRequest },
  draft: { label: 'Convert to draft', icon: GitPullRequestDraft },
  close: { label: 'Close pull request', icon: GitPullRequestClosed },
  reopen: { label: 'Reopen pull request', icon: GitPullRequest },
};

// A merged pull request is done for good, so it has nothing to change.
const actionsFor = (pull: GithubPull): PullStatusAction[] => {
  if (pull.state === 'closed') return ['reopen'];

  return [pull.draft ? 'ready' : 'draft', 'close'];
};

export const PullStatusMenu: FC<PullStatusProps> = ({ data, status }) => {
  const { pull, editable } = data;

  if (!editable || pull.state === 'merged') return <PullStatePill pull={pull} />;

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
          {actionsFor(pull).map((action) => {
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
  if (!data.editable || data.pull.state !== 'open' || !data.pull.draft) return null;

  return (
    <Button className="button pull-ready-button" onPress={() => status.change('ready')}>
      Mark ready for review
    </Button>
  );
};
