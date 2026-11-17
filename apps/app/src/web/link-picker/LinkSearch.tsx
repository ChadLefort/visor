import type { PlanningEvent } from '@visor/shared/planning';
import type { Project, Ticket } from '@visor/shared/types';
import { keepDeleteKeys } from '@visor/ui/autocomplete-keys';
import { Input } from '@visor/ui/controls';
import { displayDay, displayTime, relativeTime } from '@visor/ui/display-time';
import {
  CalendarDays,
  Check,
  GitPullRequest,
  Link2,
  ListTodo,
  MessageSquare,
  SquareKanban,
} from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import {
  Autocomplete,
  Collection,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  SearchField,
  Text,
  useFilter,
} from 'react-aria-components';

import { ProjectIcon } from '@/web/chats/projects/ProjectIcon';
import { PullStatus } from '@/web/github/parts';
import { JiraStatus } from '@/web/jira/JiraStatus';

import { type Linked, type LinkOffer, listed, offered, type TodoResult } from './offer';
import {
  type LinkChoice,
  type PullResult,
  type TicketResult,
  useLinkSearch,
} from './useLinkSearch';

const SUGGESTED = 8;

const pullName = ({ repository, number }: PullResult) =>
  `${repository.split('/').at(-1) ?? repository}#${number}`;

type Row = {
  id: string;
  choice: LinkChoice;
  icon: ReactNode;
  /** A ticket's key or a pull request's name, before its title. */
  code?: string;
  title: string;
  /** Where it stands or when it is, shown until it's linked. */
  aside?: ReactNode;
};

type Group = { name: string; rows: Row[] };

const ICON = { size: 16, 'aria-hidden': true } as const;

const chatDetail = (chat: Ticket) =>
  `${chat.repository?.split('/').at(-1) ?? 'General chat'} · ${relativeTime(chat.updatedAt)}`;

const todoRow = (todo: TodoResult): Row => ({
  id: `todo:${todo.id}`,
  choice: {
    kind: 'todo',
    item: { id: todo.id, title: todo.title, dueAt: todo.dueAt, completed: false },
  },
  icon: <ListTodo {...ICON} />,
  title: todo.title,
  aside: todo.dueAt && <span className="link-picker-aside">{displayTime(todo.dueAt)}</span>,
});

const eventRow = (event: PlanningEvent): Row => ({
  id: `event:${event.id}`,
  choice: { kind: 'event', item: event },
  icon: <CalendarDays {...ICON} />,
  title: event.title,
  aside: (
    <span className="link-picker-aside">
      {event.allDay ? `${displayDay(event.start)}, all day` : displayTime(event.start)}
    </span>
  ),
});

const chatRow = (chat: Ticket): Row => ({
  id: `chat:${chat.key}`,
  choice: { kind: 'chat', key: chat.key, summary: chat.summary },
  icon: <MessageSquare {...ICON} />,
  title: chat.summary,
  aside: <span className="link-picker-aside">{chatDetail(chat)}</span>,
});

const ticketRow = (ticket: TicketResult): Row => ({
  id: `ticket:${ticket.key}`,
  choice: { kind: 'ticket', key: ticket.key, summary: ticket.summary },
  icon: <SquareKanban {...ICON} />,
  code: ticket.key,
  title: ticket.summary,
  aside: ticket.status && (
    <JiraStatus status={ticket.status} category={ticket.statusCategory} inline />
  ),
});

const pullRow = (pull: PullResult): Row => ({
  id: `pull:${pull.url}`,
  choice: { kind: 'pull', url: pull.url, number: pull.number },
  icon: <GitPullRequest {...ICON} />,
  code: pullName(pull),
  title: pull.title,
  aside: pull.state && pull.draft !== undefined && (
    <PullStatus pull={{ ...pull, state: pull.state, draft: pull.draft }} />
  ),
});

const projectRow = (project: Project): Row => ({
  id: `project:${project.path}`,
  choice: { kind: 'project', path: project.path, name: project.name },
  icon: <ProjectIcon project={project} />,
  title: project.name,
});

const urlRow = (url: string): Row => ({
  id: `url:${url}`,
  choice: { kind: 'url', url },
  icon: <Link2 {...ICON} />,
  title: `Link ${url}`,
});

// The groups with rows, a link pasted whole first, as it's what was meant: a pull request's own row
// before the plain link to it.
const leading = (groups: Group[], pulls: PullResult[], term: string) => {
  const lead = pulls.some(({ url }) => url === term) ? ['Pull requests', 'Web link'] : ['Web link'];
  const rank = ({ name }: Group) => (lead.includes(name) ? lead.indexOf(name) : lead.length);

  return groups.filter((group) => group.rows.length).toSorted((a, b) => rank(a) - rank(b));
};

// Every group the picker shows for what's typed: local lists filtered here, searches as found.
const useGroups = (offer: LinkOffer, query: string) => {
  const kinds = new Set(offered(offer).map(({ kind }) => kind));

  const search = useLinkSearch(query, {
    work: kinds.has('ticket'),
    pulls: kinds.has('pull'),
    events: kinds.has('event'),
    projects: kinds.has('project'),
    web: kinds.has('url'),
  });

  const { contains } = useFilter({ sensitivity: 'base' });
  const term = query.trim();
  const matching = (text: string) => !term || contains(text, term);

  const groups: Group[] = [
    {
      name: 'To-dos',
      rows: (offer.todos ?? [])
        .filter((todo) => matching(todo.title))
        .slice(0, SUGGESTED)
        .map(todoRow),
    },
    {
      name: 'Events',
      rows: search.events
        .filter((event) => matching(event.title))
        .slice(0, SUGGESTED)
        .map(eventRow),
    },
    {
      name: 'Chats',
      rows: (offer.chats ?? [])
        .filter((chat) => matching(`${chat.summary} ${chat.key} ${chat.repository ?? ''}`))
        .map(chatRow),
    },
    { name: 'Tickets', rows: search.tickets.map(ticketRow) },
    { name: 'Pull requests', rows: search.pulls.map(pullRow) },
    { name: 'Web link', rows: search.urls.map(urlRow) },
    {
      name: 'Projects',
      rows: search.projects
        .filter((project) => matching(`${project.name} ${project.path}`))
        .slice(0, SUGGESTED)
        .map(projectRow),
    },
  ];

  return { groups: leading(groups, search.pulls, term), searching: search.searching };
};

const linkedIds = (linked: Linked) =>
  Object.entries(linked).flatMap(([kind, ids]) => (ids ?? []).map((id) => `${kind}:${id}`));

const LinkRow: FC<{ row: Row; linked: boolean }> = ({ row, linked }) => (
  <>
    {row.icon}
    <Text slot="label" className="link-picker-row">
      {row.code && <span className="mono">{row.code}</span>}
      <span className="link-picker-title">{row.title}</span>
      {linked ? (
        <span className="link-picker-linked">
          <Check size={14} aria-hidden="true" />
          Linked
        </span>
      ) : (
        row.aside
      )}
    </Text>
  </>
);

type LinkSearchProps = {
  offer: LinkOffer;
  linked: Linked;
  onLink: (choice: LinkChoice) => void;
};

// One search over everything a place can link, grouped, with what's linked already marked and not
// offered again.
export const LinkSearch: FC<LinkSearchProps> = ({ offer, linked, onLink }) => {
  const [query, setQuery] = useState('');
  const { groups, searching } = useGroups(offer, query);
  const disabled = linkedIds(linked);

  const noun = listed(
    offered(offer).map(({ many }) => many),
    'and',
  );

  // A phone fits two kinds in the prompt; with more, the title above already names them.
  const placeholder = offered(offer).length > 2 ? 'Search' : `Search ${noun}`;

  return (
    <Autocomplete inputValue={query} onInputChange={setQuery}>
      <SearchField className="picker-search field-ring" aria-label={`Search ${noun}`} autoFocus>
        <Input noPasswordManager placeholder={placeholder} onKeyDownCapture={keepDeleteKeys} />
      </SearchField>
      <Menu
        className="run-actions-menu link-picker-menu"
        aria-label={noun.charAt(0).toUpperCase() + noun.slice(1)}
        aria-busy={searching || undefined}
        disabledKeys={disabled}
        onAction={(id) => {
          const row = groups.flatMap((group) => group.rows).find((item) => item.id === id);

          if (row) onLink(row.choice);
        }}
        renderEmptyState={() => (
          <p className="picker-note">{searching ? 'Searching…' : 'Nothing matches.'}</p>
        )}
      >
        {groups.map((group) => (
          <MenuSection key={group.name}>
            <Header>{group.name}</Header>
            <Collection items={group.rows} dependencies={[linked]}>
              {(row) => (
                <MenuItem id={row.id} textValue={`${row.code ?? ''} ${row.title}`.trim()}>
                  <LinkRow row={row} linked={disabled.includes(row.id)} />
                </MenuItem>
              )}
            </Collection>
          </MenuSection>
        ))}
      </Menu>
    </Autocomplete>
  );
};
