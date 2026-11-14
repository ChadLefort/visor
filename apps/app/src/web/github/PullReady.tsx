import type { GithubPullDetail } from '@visor/shared/github';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, GitPullRequest, GitPullRequestDraft } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { PullStatePill } from './parts';
import { pullStage } from './stage';
import type { usePullReady } from './usePullReady';
import '@/web/runs/assets/toolbar.css';

type PullReadyProps = {
  data: Pick<GithubPullDetail, 'pull' | 'editable'>;
  ready: ReturnType<typeof usePullReady>;
};

const available = ({ pull, editable }: PullReadyProps['data']) => editable && pull.state === 'open';

export const PullStatusMenu: FC<PullReadyProps> = ({ data, ready }) => {
  if (!available(data)) return <PullStatePill pull={data.pull} />;

  const draft = data.pull.draft;
  const Icon = draft ? GitPullRequestDraft : GitPullRequest;
  const ActionIcon = draft ? GitPullRequest : GitPullRequestDraft;
  const status = draft ? 'Draft' : 'Open';

  return (
    <MenuTrigger>
      <Button
        className="pull-state-pill pull-state-button"
        data-state={draft ? 'draft' : 'open'}
        data-stage={pullStage(data.pull)}
        aria-label={`Status: ${status}. Change status`}
      >
        <Icon size={16} aria-hidden="true" />
        {status}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Change pull request status"
        className="run-actions-popover"
        placement="bottom start"
      >
        <Menu className="run-actions-menu" aria-label="Change pull request status">
          <MenuItem id={draft ? 'ready' : 'draft'} onAction={() => ready.change(!draft)}>
            <ActionIcon size={16} aria-hidden="true" />
            <Text slot="label">{draft ? 'Mark ready for review' : 'Convert to draft'}</Text>
          </MenuItem>
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

export const PullReadyButton: FC<PullReadyProps> = ({ data, ready }) => {
  if (!available(data) || !data.pull.draft) return null;

  return (
    <Button className="button pull-ready-button" onPress={() => ready.change(false)}>
      Mark ready for review
    </Button>
  );
};
