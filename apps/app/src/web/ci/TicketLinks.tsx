import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { chatTickets } from '@visor/shared/chats';
import { ticketPulls } from '@visor/shared/dashboard';
import { isChat, type Ticket } from '@visor/shared/types';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { Bone } from '@visor/ui/Skeleton';
import { GitPullRequest, Hand, SquareArrowOutUpRight, SquareKanban } from 'lucide-react';
import type * as React from 'react';

import { isGithubUrl } from '@/web/github/links';
import { PullStatus } from '@/web/github/parts';
import { pullOptions } from '@/web/github/queries';
import { JiraStatus } from '@/web/jira/JiraStatus';
import { issueOptions } from '@/web/jira/queries';
import { useChatPlanningLinks } from '@/web/planning/chat-planning-links';

import { type ChatLinkChanges, useChatLinkChanges } from './chat-links';
import { AddChatLink, ChatPlanningChips, Removable } from './ChatLinks';
import { ChecksButton } from './ChecksDialog';
import { jiraKeyOf, pullOf } from './link-targets';
import { pullLabel } from './pulls';
import { PullsMenu } from './PullsMenu';
import { ticketLinksOptions } from './queries';
import { ResourceLinks } from './ResourceLinks';
import './assets/ci.css';

// Jira, the pull requests and their checks, wherever the ticket has them. Each opens its in-app
// page, which links on to Jira or GitHub, and says where it stands, in the colors those pages use.
// Where a chip's ticket or pull request stands, as a bone while it's read, so the chip doesn't widen
// and push the title back once it lands.
const StatusBone: React.FC = () => (
  <span className="status-label" aria-hidden="true">
    <Bone width={7} height={7} className="bone-round" />
    <Bone width={62} />
  </span>
);

const JiraKeyLink: React.FC<{ jiraKey: string }> = ({ jiraKey }) => {
  const issue = useQuery(issueOptions(jiraKey));

  return (
    <Link className="button header-link" to="/jira/$key" params={{ key: jiraKey }}>
      <SquareKanban size={15} aria-hidden="true" />
      {jiraKey}
      {issue.data ? (
        <JiraStatus status={issue.data.status} category={issue.data.statusCategory} inline />
      ) : (
        issue.isPending && <StatusBone />
      )}
    </Link>
  );
};

const JiraLink: React.FC<{ url: string }> = ({ url }) => {
  const key = jiraKeyOf(url);

  if (key) return <JiraKeyLink jiraKey={key} />;

  return (
    <a className="button header-link" href={url} target="_blank" rel="noopener noreferrer">
      <SquareArrowOutUpRight size={15} aria-hidden="true" />
      Jira
    </a>
  );
};

// One pull request is a plain link to its page with where it stands; several get a menu.
const PullLink: React.FC<{ url: string; label: string }> = ({ url, label }) => {
  const target = pullOf(url);

  const read = useQuery({
    ...pullOptions(`${target?.owner}/${target?.repo}`, Number(target?.number)),
    enabled: Boolean(target),
  });

  const pull = read.data?.pull;

  if (!target)
    return (
      <a className="button header-link" href={url} target="_blank" rel="noopener noreferrer">
        {isGithubUrl(url) ? (
          <GithubIcon size={15} />
        ) : (
          <GitPullRequest size={15} aria-hidden="true" />
        )}
        {label}
      </a>
    );

  return (
    <Link className="button header-link" to="/github/$owner/$repo/pull/$number" params={target}>
      <GitPullRequest size={15} aria-hidden="true" />
      {label}
      {pull ? <PullStatus pull={pull} /> : read.isPending && <StatusBone />}
    </Link>
  );
};

type PullLinksProps = { ticket: Ticket; links: ChatLinkChanges; removable: boolean };

const PullLinks: React.FC<PullLinksProps> = ({ ticket, links, removable }) => {
  const pulls = ticketPulls(ticket);
  const [only] = pulls;
  const remove = (url: string) => links.change({ kind: 'pull', url, set: false });

  if (pulls.length > 1) return <PullsMenu ticket={ticket} onRemove={remove} />;

  if (!only) return null;

  const chip = <PullLink url={only.url} label={pullLabel(only)} />;

  return removable ? (
    <Removable
      target={{ kind: 'pull', url: only.url, label: pullLabel(only) }}
      onRemove={() => remove(only.url)}
    >
      {chip}
    </Removable>
  ) : (
    chip
  );
};

// A chat's Jira tickets, its primary first, each showing as soon as it's linked and coming off from
// the header; the read only says where the primary opens in Jira. A Jira run is its ticket, which
// stays.
const ChatJiraLinks: React.FC<{ ticket: Ticket; links: ChatLinkChanges }> = ({ ticket, links }) => {
  const jira = useQuery(ticketLinksOptions(ticket)).data?.jira;
  const url = jira?.state === 'available' ? jira.url : undefined;

  return chatTickets(ticket).map(({ key }) => (
    <Removable
      key={key}
      target={{ kind: 'ticket', key, url: url && jiraKeyOf(url) === key ? url : undefined }}
      onRemove={() => links.change({ kind: 'ticket', key, set: false })}
    >
      <JiraKeyLink jiraKey={key} />
    </Removable>
  ));
};

const RunJiraLink: React.FC<{ ticket: Ticket }> = ({ ticket }) => {
  const links = useQuery(ticketLinksOptions(ticket));
  const jira = links.data?.jira;

  // A Jira ticket's chip is its own key, so it shows while the read says where it opens.
  if (links.isPending && ticket.source === 'jira') return <JiraKeyLink jiraKey={ticket.key} />;

  return jira?.state === 'available' ? <JiraLink url={jira.url} /> : null;
};

const ChatTicketLinks: React.FC<{ ticket: Ticket }> = ({ ticket: reported }) => {
  const links = useChatLinkChanges(reported);
  const planning = useChatPlanningLinks(reported.key);
  const { ticket } = links;

  return (
    <>
      <ChatJiraLinks ticket={ticket} links={links} />
      <PullLinks ticket={ticket} links={links} removable />
      <ChatPlanningChips chat={ticket.key} links={planning} />
      <TicketExtras ticket={ticket} />
      <AddChatLink ticket={ticket} links={links} planning={planning} />
    </>
  );
};

const RunTicketLinks: React.FC<{ ticket: Ticket }> = ({ ticket: reported }) => {
  const links = useChatLinkChanges(reported);
  const { ticket } = links;

  return (
    <>
      <RunJiraLink ticket={ticket} />
      <PullLinks ticket={ticket} links={links} removable={false} />
      <TicketExtras ticket={ticket} />
    </>
  );
};

const TicketExtras: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <>
    {ticketPulls(ticket).length > 0 && <ChecksButton ticket={ticket} />}
    <ResourceLinks ticket={ticket} />
    {/* A fix the heartbeat handed over can't be pushed until the owner replies. */}
    {ticket.pushHold && (
      <span className="push-hold" title="Reply in the conversation to let Visor push its fix.">
        <Hand size={15} aria-hidden="true" />
        Push waits for you
      </span>
    )}
  </>
);

export const TicketLinks: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <nav className="ticket-links" aria-label={isChat(ticket) ? 'Chat links' : 'Ticket links'}>
    {isChat(ticket) ? <ChatTicketLinks ticket={ticket} /> : <RunTicketLinks ticket={ticket} />}
  </nav>
);
