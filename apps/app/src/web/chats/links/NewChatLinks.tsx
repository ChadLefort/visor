import type { PlanningSource } from '@visor/shared/planning';
import { linkedTodo } from '@visor/shared/todo-list';
import type { Project } from '@visor/shared/types';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { CalendarDays, GitPullRequest, ListTodo, LoaderCircle, SquareKanban } from 'lucide-react';
import type { FC } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { PullStatus } from '@/web/github/parts';
import { pullStatusLabel } from '@/web/github/stage';
import { JiraStatus } from '@/web/jira/JiraStatus';
import { LinkPicker } from '@/web/link-picker/LinkPicker';
import { linkedId } from '@/web/link-picker/offer';
import { useSourceTitle } from '@/web/planning/hooks';
import { type LinkChip, LinkChips } from '@/web/planning/LinkChips';

import type { NewChatLinks as Links } from './useNewChatLinks';
import { WhereChip } from './WhereChip';
import './assets/new-chat-links.css';

const ticketChip = ({ key, issue }: Links['tickets'][number]): LinkChip => ({
  id: `ticket:${key}`,
  label: key,
  name: `Jira ticket ${key}${issue ? `, ${issue.status}` : ''}`,
  icon: <SquareKanban size={15} aria-hidden="true" />,
  detail: issue && <JiraStatus status={issue.status} category={issue.statusCategory} inline />,
  href: issue?.url,
});

const pullChip = (pull: Links['pulls'][number]): LinkChip => {
  const label = `${pull.repository.split('/').at(-1)}#${pull.number}`;

  return {
    id: `pull:${pull.url}`,
    label,
    name: `Pull request ${label}${pull.detail ? `, ${pullStatusLabel(pull.detail)}` : ''}`,
    icon: <GitPullRequest size={15} aria-hidden="true" />,
    detail: pull.detail && <PullStatus pull={pull.detail} />,
    href: pull.url,
  };
};

// A todo or event shows by its title once the dashboard or calendar has it, and by its kind until.
const sourceChip = (source: PlanningSource, title: string | undefined): LinkChip => ({
  id: 'source',
  label: title ?? (source.kind === 'todo' ? 'Todo' : 'Event'),
  icon:
    source.kind === 'todo' ? (
      <ListTodo size={15} aria-hidden="true" />
    ) : (
      <CalendarDays size={15} aria-hidden="true" />
    ),
});

// A chip's or a row's id, `ticket:KEY` or `pull:URL`, as what to take off; anything else is the
// todo or event the chat starts from.
const removal = (id: string) => {
  const colon = id.indexOf(':');
  const value = id.slice(colon + 1);

  if (id.startsWith('ticket:')) return { kind: 'ticket' as const, value };

  return id.startsWith('pull:') ? { kind: 'pull' as const, value } : { kind: 'source' as const };
};

// Says the worktree's pull request is still being looked for; sending doesn't wait on it.
const FindingPull = () => (
  <span className="filter-chip new-chat-finding" role="status">
    <LoaderCircle size={15} className="spin" aria-hidden="true" />
    finding PR…
  </span>
);

type NewChatLinksProps = {
  project?: Project;
  links: Links;
  isDisabled: boolean;
  /** Whether "+ Link" is open, which a phone's + menu opens too. */
  linking: boolean;
  onLinkingChange: (open: boolean) => void;
  /** Whether the folder menu is open, which a phone's + menu opens too. */
  choosing: boolean;
  onChoosingChange: (open: boolean) => void;
};

/**
 * Where a new chat works and everything it starts linked to, as chips at the top of the composer:
 * what "+ Link" picked, and what came with the page, like the todo a chat was started from.
 */
export const NewChatLinks: FC<NewChatLinksProps> = ({
  project,
  links,
  isDisabled,
  linking,
  onLinkingChange,
  choosing,
  onChoosingChange,
}) => {
  const todos = useDashboardPart(({ todos }) => todos ?? []).data;
  const source = useSourceTitle(links.source);
  const open = (todos ?? []).filter((todo) => !todo.completedAt);

  const linkedTodoId =
    links.source?.kind === 'todo'
      ? (linkedTodo(todos ?? [], links.source.id)?.id ?? links.source.id)
      : undefined;

  const chips = [
    ...(links.source ? [sourceChip(links.source, source.title)] : []),
    ...links.tickets.map(ticketChip),
    ...links.pulls.map(pullChip),
  ];

  return (
    <div className="new-chat-links" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
      <LinkChips
        label="Where and links"
        leading={
          <WhereChip
            project={project}
            place={links.place}
            onChange={links.choosePlace}
            isDisabled={isDisabled}
            isOpen={choosing}
            onOpenChange={onChoosingChange}
          />
        }
        links={chips}
        disabled={isDisabled}
        onRemove={(id) => links.remove(removal(id))}
        picker={
          <>
            {links.finding && <FindingPull />}
            <LinkPicker
              className="filter-chip"
              placement="top start"
              isDisabled={isDisabled}
              isOpen={linking}
              onOpenChange={onLinkingChange}
              offer={{ work: true, events: true, todos: open }}
              linked={{
                ticket: links.tickets.map(({ key }) => key),
                pull: links.pulls.map(({ url }) => url),
                todo: linkedTodoId ? [linkedTodoId] : [],
                event: links.source?.kind === 'event' ? [links.source.id] : [],
              }}
              single={['todo', 'event']}
              onLink={links.add}
              onUnlink={(choice) => links.remove(removal(linkedId(choice)))}
            />
          </>
        }
      />
      {links.source && source.error && (
        <ErrorNotice retry={source.retry}>{source.error}</ErrorNotice>
      )}
    </div>
  );
};
