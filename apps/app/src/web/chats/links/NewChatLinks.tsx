import { pullStatusLabel } from '@visor/shared/github/github-stage';
import { linkedId } from '@visor/shared/link-picker/offer';
import type { Project } from '@visor/shared/projects/projects';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { linkedTodo } from '@visor/shared/todos/todo-list';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { CalendarDays, ListTodo } from 'lucide-react';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { PullStatus } from '~/web/github/parts';
import { JiraStatus } from '~/web/jira/JiraStatus';
import { LinkPicker, LinkSheet } from '~/web/link-picker/LinkPicker';
import type { LinkSearchProps } from '~/web/link-picker/LinkSearch';
import { useSourceTitle } from '~/web/planning/hooks';
import { LinkChips } from '~/web/planning/LinkChips';
import type { LinkChip } from '~/web/planning/LinkChips';
import { RunsInChip } from '~/web/vms/RunsInChip';

import type { DirectoryChoice } from './useDirectoryChoice';
import type { NewChatLinks as Links } from './useNewChatLinks';
import { WhereChip } from './WhereChip';
import './assets/new-chat-links.css';

const ticketChip = ({ key, issue }: Links['tickets'][number]): LinkChip => ({
  id: `ticket:${key}`,
  label: key,
  name: `Jira ticket ${key}${issue ? `, ${issue.status}` : ''}`,
  icon: <JiraIcon size={15} />,
  detail: issue && <JiraStatus status={issue.status} category={issue.statusCategory} inline />,
  href: issue?.url,
});

const pullChip = (pull: Links['pulls'][number]): LinkChip => {
  const label = `${pull.repository.split('/').at(-1)}#${pull.number}`;

  return {
    id: `pull:${pull.url}`,
    label,
    name: `Pull request ${label}${pull.detail ? `, ${pullStatusLabel(pull.detail)}` : ''}`,
    icon: <GithubIcon size={15} />,
    detail: pull.detail && <PullStatus pull={pull.detail} />,
    href: pull.url,
  };
};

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

const removal = (id: string) => {
  const colon = id.indexOf(':');
  const value = id.slice(colon + 1);

  if (id.startsWith('ticket:')) return { kind: 'ticket' as const, value };

  return id.startsWith('pull:') ? { kind: 'pull' as const, value } : { kind: 'source' as const };
};

// Says the worktree's pull request is still being looked for; sending doesn't wait on it.
const FindingPull = () => (
  <span className="filter-chip new-chat-finding" role="status">
    <LoadingRing size={15} />
    finding PR…
  </span>
);

const useNewChatLinkSearch = (links: Links): LinkSearchProps => {
  const todos = useDashboardPart(({ todos }) => todos ?? []).data ?? [];

  const linkedTodoId =
    links.source?.kind === 'todo'
      ? (linkedTodo(todos, links.source.id)?.id ?? links.source.id)
      : undefined;

  return {
    offer: { work: true, events: true, todos: todos.filter((todo) => !todo.completedAt) },
    linked: {
      ticket: links.tickets.map(({ key }) => key),
      pull: links.pulls.map(({ url }) => url),
      todo: linkedTodoId ? [linkedTodoId] : [],
      event: links.source?.kind === 'event' ? [links.source.id] : [],
    },
    single: ['todo', 'event'],
    onLink: links.add,
    onUnlink: (choice) => links.remove(removal(linkedId(choice))),
  };
};

type NewChatLinkSheetProps = {
  links: Links;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const NewChatLinkSheet: FC<NewChatLinkSheetProps> = ({ links, ...open }) => (
  <LinkSheet {...open} {...useNewChatLinkSearch(links)} />
);

type NewChatLinksProps = {
  project?: Project;
  links: Links;
  directory: DirectoryChoice;
  isDisabled: boolean;
};

export const NewChatLinks: FC<NewChatLinksProps> = ({ project, links, directory, isDisabled }) => {
  const source = useSourceTitle(links.source);
  const search = useNewChatLinkSearch(links);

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
          <>
            <WhereChip
              project={project}
              place={links.place}
              onChange={links.choosePlace}
              directory={directory}
              isDisabled={isDisabled}
            />
            <RunsInChip
              folder={links.runsIn.folder}
              vm={links.runsIn.vm}
              onChange={links.runsIn.pick}
              isDisabled={isDisabled}
            />
          </>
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
              {...search}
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
