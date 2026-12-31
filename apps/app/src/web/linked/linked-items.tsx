import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, linkOptions, useNavigate } from '@tanstack/react-router';
import { chatTickets } from '@visor/shared/chats/chats';
import { resourceContainers } from '@visor/shared/chats/resources';
import { isChat, runsOffHost } from '@visor/shared/chats/ticket';
import type { PullRequest, Ticket } from '@visor/shared/chats/ticket';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import { parsePullPrefix } from '@visor/shared/github/github';
import { pullStage, pullStatusLabel } from '@visor/shared/github/github-stage';
import { pullLabel } from '@visor/shared/github/pull-label';
import type { WorkStage } from '@visor/shared/github/work-stage';
import { ticketPulls } from '@visor/shared/home/dashboard';
import { statusStage } from '@visor/shared/jira/jira-boards';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { displayTime } from '@visor/shared/time/display-time';
import { eventSearch } from '@visor/shared/todos/event-search';
import type { PlanningEvent, PlanningTodo } from '@visor/shared/todos/planning';
import { ticketRunsInLabel } from '@visor/shared/vms/runs-in';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { CopyButton } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { displayDay } from '@visor/ui/display-time';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import {
  CalendarDays,
  Check,
  Container,
  Copy,
  ExternalLink,
  GitPullRequest,
  Globe,
  Link2,
  ListTodo,
  Server,
  Smartphone,
  SquareArrowOutUpRight,
  SquareKanban,
} from 'lucide-react';
import type { ComponentPropsWithRef, JSX, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { useChatLinkChanges } from '~/web/ci/chat-links';
import { usePhone } from '~/web/ci/phone';
import { ticketLinksOptions } from '~/web/ci/queries';
import { useResourceLinks } from '~/web/ci/resources';
import { useChatLinkPicker } from '~/web/ci/useChatLinkPicker';
import { useChecks } from '~/web/ci/useChecks';
import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { isGithubUrl } from '~/web/github/links';
import { PullStatus } from '~/web/github/parts';
import { JiraStatus } from '~/web/jira/JiraStatus';
import { issueOptions } from '~/web/jira/queries';
import { useJiraBoard } from '~/web/jira/useJiraBoard';
import { useChatPlanningLinks } from '~/web/planning/chat-planning-links';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';
import { useKnownVms } from '~/web/vms/hooks';

type OpenProps = Pick<ComponentPropsWithRef<'a'>, 'className' | 'aria-label' | 'children'> & {
  onClick?: () => void;
  'data-stage'?: WorkStage;
};

export type LinkedItem = {
  id: string;
  name: string;
  icon: ReactNode;
  title: string;
  detail?: string;
  hint?: string;
  status?: ReactNode;
  statusLabel?: string;
  stage?: WorkStage;
  open?: (props: OpenProps) => JSX.Element;
  menu?: (ContextMenuItem | undefined)[];
  remove?: () => void;
};

type LinkedGroup = { title: string; items: LinkedItem[] };

const ICON = { size: 16, 'aria-hidden': true } as const;

const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

const outward =
  (href: string) =>
  ({ children, ...props }: OpenProps) => (
    <a {...props} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );

const pressed =
  (onPress: () => void, isDisabled = false) =>
  ({ className, children, 'aria-label': label, onClick }: OpenProps) => (
    <Button
      className={className}
      aria-label={label}
      isDisabled={isDisabled}
      onClick={onClick}
      onPress={onPress}
    >
      {children}
    </Button>
  );

const externally = (label: string, url: string): ContextMenuItem => ({
  id: 'external',
  label,
  icon: SquareArrowOutUpRight,
  onAction: () => openExternal(url),
});

const when = (label: string) => <span className="linked-when">{label}</span>;

type Unlink = (choice: LinkChoice) => () => void;

const useTickets = (ticket: Ticket, unlink: Unlink): LinkedItem[] => {
  const navigate = useNavigate();
  const board = useJiraBoard();
  const chat = isChat(ticket);

  const linked = chat
    ? chatTickets(ticket)
    : ticket.source === 'jira'
      ? [{ key: ticket.key, summary: ticket.summary }]
      : [];

  const external = useQuery({ ...ticketLinksOptions(ticket), enabled: linked.length > 0 }).data;
  const issues = useQueries({ queries: linked.map(({ key }) => issueOptions(key)) });

  return linked.map(({ key, summary }, index) => {
    const issue = issues[index]?.data;
    const site = chat ? external?.linkedJira?.[key] : external?.jira;
    const link = linkOptions({ to: '/jira/$key', params: { key } });

    return {
      id: key,
      name: `Jira ticket ${key}`,
      icon: <JiraIcon size={16} />,
      title: key,
      detail: issue?.summary ?? summary,
      status: issue && <JiraStatus status={issue.status} category={issue.statusCategory} inline />,
      statusLabel: issue?.status,
      stage: issue && statusStage(issue.status, board, issue.statusCategory),
      open: (props) => <Link {...props} {...link} />,
      menu: [
        {
          id: 'open',
          label: `Open ${key}`,
          icon: SquareKanban,
          onAction: () => void navigate(link),
        },
        site?.state === 'available' ? externally('Open in Jira', site.url) : undefined,
        { id: 'copy-key', label: 'Copy key', icon: Copy, onAction: () => void copyText(key) },
        site?.state === 'available'
          ? {
              id: 'copy-link',
              label: 'Copy link',
              icon: Link2,
              onAction: () => void copyText(site.url),
            }
          : undefined,
      ],
      remove: chat ? unlink({ kind: 'ticket', key }) : undefined,
    };
  });
};

type PullsOptions = {
  ticket: Ticket;
  locked: readonly string[];
  unlink: Unlink;
  detailOf: ReturnType<typeof useChecks>['detailOf'];
};

const usePulls = ({ ticket, locked, unlink, detailOf }: PullsOptions) => {
  const navigate = useNavigate();
  const pulls = ticketPulls(ticket);

  return pulls.map((pull: PullRequest): LinkedItem => {
    const { url, number } = pull;
    const label = pullLabel(pull, pulls);
    const target = parsePullPrefix(url);
    const link = target && linkOptions({ to: '/github/$owner/$repo/pull/$number', params: target });
    const detail = detailOf(url);
    const isRemovable = (isChat(ticket) || pulls.length > 1) && !locked.includes(url);

    return {
      id: url,
      name: `pull request ${label}`,
      icon: isGithubUrl(url) ? <GithubIcon size={16} /> : <GitPullRequest {...ICON} />,
      title: label,
      detail: detail?.title,
      status: detail && <PullStatus pull={detail} />,
      statusLabel: detail && pullStatusLabel(detail),
      stage: detail && pullStage(detail),
      open: link ? (props) => <Link {...props} {...link} /> : outward(url),
      menu: [
        link && {
          id: 'open',
          label: `Open ${label}`,
          icon: GitPullRequest,
          onAction: () => void navigate(link),
        },
        externally(isGithubUrl(url) ? 'Open in GitHub' : 'Open in browser', url),
      ],
      remove: isRemovable ? unlink({ kind: 'pull', url, number }) : undefined,
    };
  });
};

const todoStatus = ({ completed, dueAt }: PlanningTodo) => {
  if (completed) return 'Done';

  return dueAt && displayTime(dueAt);
};

const eventStatus = ({ allDay, start }: PlanningEvent) =>
  allDay ? `${displayDay(start)}, all day` : displayTime(start);

type PlanningOptions = {
  planning: ReturnType<typeof useChatPlanningLinks>['planning'];
  locked: ReturnType<typeof useChatLinkPicker>['locked'];
  unlink: Unlink;
};

const planningItems = ({ planning, locked, unlink }: PlanningOptions): LinkedItem[] => [
  ...(planning?.todos ?? []).map((todo): LinkedItem => {
    const due = todoStatus(todo);

    return {
      id: todo.id,
      name: `todo ${todo.title}`,
      icon: todo.completed ? <Check {...ICON} /> : <ListTodo {...ICON} />,
      title: todo.title,
      status: due && when(due),
      open: (props) => <Link {...props} to="/todos" search={{ todo: todo.id }} />,
      remove: locked?.todo?.includes(todo.id) ? undefined : unlink({ kind: 'todo', item: todo }),
    };
  }),
  ...(planning?.events ?? []).map((event): LinkedItem => ({
    id: event.id,
    name: `event ${event.title}`,
    icon: <CalendarDays {...ICON} />,
    title: event.title,
    status: when(eventStatus(event)),
    open: (props) => <Link {...props} to="/calendar" search={eventSearch(event)} />,
    remove: locked?.event?.includes(event.id) ? undefined : unlink({ kind: 'event', item: event }),
  })),
];

const usePages = (ticket: Ticket): LinkedItem[] => {
  const links = useResourceLinks(ticket);
  const phone = usePhone(ticket);

  return [
    ...links.map(({ target, title }): LinkedItem => ({
      id: target,
      name: title,
      icon: isGithubUrl(target) ? <GithubIcon size={16} /> : <ExternalLink {...ICON} />,
      title,
      detail: target.replace(/^https?:\/\//, ''),
      open: outward(target),
    })),
    ...phone.clients.map(({ service }): LinkedItem => ({
      id: `phone:${service}`,
      name: service,
      icon: <Smartphone {...ICON} />,
      title: `Open ${service} on phone`,
      open: pressed(() => phone.open(service), phone.change.isPending),
    })),
    ...resourceContainers(ticket).map(({ target, title }): LinkedItem => ({
      id: target,
      name: title,
      icon: <Container {...ICON} />,
      title,
      detail: target,
      status: <CopyButton label={`Copy ${target}`} value={target} />,
    })),
  ];
};

const useVm = (ticket: Ticket): LinkedItem[] => {
  const running = useKnownVms()?.find(({ folder }) => folder === ticket.vm)?.running;

  if (!runsOffHost(ticket.workspaceRuntime)) return [];

  return [
    {
      id: 'vm',
      name: 'VM',
      icon: <Server {...ICON} />,
      title: ticketRunsInLabel(ticket),
      status:
        running === undefined ? undefined : (
          <span className="status-label" data-stage={running ? 'approved' : 'new'}>
            <span className="status-label-dot" aria-hidden="true" />
            {running ? 'Running' : 'Stopped'}
          </span>
        ),
    },
  ];
};

const browserItems = (
  browser: Ticket['browser'],
  visibility: SidePaneVisibility | undefined,
): LinkedItem[] => {
  if (!browser || !visibility) return [];

  return [
    {
      id: 'browser',
      name: 'Browser',
      icon: <Globe {...ICON} />,
      title: URL.parse(browser.url)?.host || 'New tab',
      detail: 'Browser pane',
      status: when(visibility.shown ? 'Shown' : 'Hidden'),
      open: pressed(visibility.toggle, visibility.pending),
    },
  ];
};

const checksItem = (checks: ReturnType<typeof useChecks>['checks']): LinkedItem[] =>
  checks
    ? [
        {
          id: 'checks',
          name: 'Checks',
          icon: <CiStatusIcon state={checks.state} />,
          title: 'Checks',
          status: (
            <span className="ci-status" data-state={checks.state} aria-hidden="true">
              {CHECK_STATE[checks.state].label}
            </span>
          ),
          statusLabel: CHECK_STATE[checks.state].label,
          open: pressed(checks.open),
        },
      ]
    : [];

export const useLinkedItems = (reported: Ticket, browserPane?: SidePaneVisibility) => {
  const links = useChatLinkChanges(reported);
  const planning = useChatPlanningLinks(reported.key);
  const { ticket } = links;
  const picker = useChatLinkPicker({ ticket, links, planning });
  const unlink: Unlink = (choice) => () => picker.onUnlink(choice);
  const { checks, detailOf } = useChecks(ticket);
  const { locked } = picker;
  const tickets = useTickets(ticket, unlink);
  const pulls = usePulls({ ticket, locked: locked?.pull ?? [], unlink, detailOf });
  const planned = planningItems({ planning: planning.planning, locked, unlink });
  const pages = usePages(ticket);
  const vm = useVm(ticket);
  const checking = checksItem(checks);

  const linked: LinkedGroup[] = [
    { title: tickets.length > 1 ? 'Tickets' : 'Ticket', items: tickets },
    { title: pulls.length > 1 ? 'Pull requests' : 'Pull request', items: [...pulls, ...checking] },
    { title: 'Planning', items: planned },
    { title: 'Links', items: pages },
  ];

  const running = {
    title: 'Running',
    items: [...vm, ...browserItems(ticket.browser, browserPane)],
  };

  return {
    ticket: tickets[0],
    pull: pulls.find(({ id }) => id === ticket.pullRequest?.url) ?? pulls.at(-1),
    checks,
    linked: linked.filter(({ items }) => items.length > 0),
    menu: linked.toSpliced(2, 0, running).filter(({ items }) => items.length > 0),
    count: tickets.length + pulls.length + planned.length + pages.length + vm.length,
    picker: isChat(ticket) ? picker : undefined,
  };
};

export type LinkedItems = ReturnType<typeof useLinkedItems>;
