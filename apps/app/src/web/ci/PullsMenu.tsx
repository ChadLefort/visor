import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ticketPulls } from '@visor/shared/dashboard';
import { PULL_REQUEST_URL } from '@visor/shared/github';
import type { PullRequest, Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, GitPullRequest, X } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuSection, MenuTrigger, Separator, Text } from 'react-aria-components';

import { PullStateIcon, PullStatus } from '@/web/github/parts';
import { pullOptions } from '@/web/github/queries';

import { pullLabel } from './pulls';
import './assets/ci.css';

const PullItem: FC<{ pull: PullRequest; all: PullRequest[] }> = ({ pull, all }) => {
  const [, owner = '', repo = ''] = PULL_REQUEST_URL.exec(pull.url) ?? [];

  const detail = useQuery({
    ...pullOptions(`${owner}/${repo}`, pull.number),
    enabled: Boolean(repo),
  }).data?.pull;

  return (
    <>
      {/* One GitHub hasn't described yet still gets a pull request mark in the icon column. */}
      {detail ? (
        <PullStateIcon pull={detail} size={16} />
      ) : (
        <GitPullRequest size={16} aria-hidden="true" className="pulls-menu-unknown" />
      )}
      <Text slot="label" className="pulls-menu-label">
        <span className="mono">{pullLabel(pull, all)}</span>
        {detail && <PullStatus pull={detail} />}
      </Text>
      {detail && <Text slot="description">{detail.title}</Text>}
    </>
  );
};

type PullsListProps = {
  pulls: PullRequest[];
  removable: PullRequest[];
  onAction: (id: string) => void;
};

const PullsList: FC<PullsListProps> = ({ pulls, removable, onAction }) => (
  <Menu
    className="run-actions-menu"
    aria-label="Pull requests"
    onAction={(key) => onAction(String(key))}
  >
    <MenuSection aria-label="Open a pull request">
      {pulls.map((pull) => (
        <MenuItem
          key={pull.url}
          id={`open:${pull.url}`}
          textValue={pullLabel(pull, pulls)}
          className="menu-option-plain"
        >
          <PullItem pull={pull} all={pulls} />
        </MenuItem>
      ))}
    </MenuSection>
    {removable.length > 0 && <Separator />}
    {removable.length > 0 && (
      <MenuSection aria-label="Remove links">
        {removable.map((pull) => (
          <MenuItem
            key={pull.url}
            id={`remove:${pull.url}`}
            textValue={`Remove link to ${pullLabel(pull, pulls)}`}
            className="menu-option-plain"
          >
            <X size={15} aria-hidden="true" />
            <Text slot="label">Remove link to {pullLabel(pull, pulls)}</Text>
          </MenuItem>
        ))}
      </MenuSection>
    )}
  </Menu>
);

// Menu ids say what to do: open a pull request's page or remove its link, by its URL.
const usePullActions = (onRemove: (url: string) => void) => {
  const navigate = useNavigate();

  return (id: string) => {
    const [action, url = ''] = id.split(/:(.*)/s);

    if (action === 'remove') {
      onRemove(url);

      return;
    }

    const [, owner = '', repo = '', number = ''] = PULL_REQUEST_URL.exec(url) ?? [];

    if (repo)
      void navigate({ to: '/github/$owner/$repo/pull/$number', params: { owner, repo, number } });
  };
};

/**
 * A conversation's pull requests when it has several, from its header: each opens its page, and
 * ones linked by hand come off again. A finished stacked part stays, since it's the conversation's
 * history. "+ Link" links another.
 */
export const PullsMenu: FC<{ ticket: Ticket; onRemove: (url: string) => void }> = ({
  ticket,
  onRemove,
}) => {
  const pulls = ticketPulls(ticket);
  const act = usePullActions(onRemove);

  const parts = new Set(
    ticket.results.flatMap((result) =>
      result.part?.pullRequest ? [result.part.pullRequest.url] : [],
    ),
  );

  const label = `${pulls.length} pull requests`;

  return (
    <MenuTrigger>
      <Button className="button header-link" aria-label={`Pull requests: ${label}`}>
        <GitPullRequest size={15} aria-hidden="true" />
        {label}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Pull requests"
        className="run-actions-popover"
        placement="bottom end"
      >
        <PullsList
          pulls={pulls}
          removable={pulls.filter((pull) => !parts.has(pull.url))}
          onAction={act}
        />
      </ResponsivePopover>
    </MenuTrigger>
  );
};
