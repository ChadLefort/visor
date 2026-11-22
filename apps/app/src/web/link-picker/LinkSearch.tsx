import type { PlanningEvent } from '@visor/shared/planning';
import type { Project } from '@visor/shared/types';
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
  type Selection,
  Text,
} from 'react-aria-components';

import { ProjectIcon } from '@/web/chats/projects/ProjectIcon';
import { PullStatus } from '@/web/github/parts';
import { JiraStatus } from '@/web/jira/JiraStatus';

import type { LinkChoice, LinkKind, PullResult, TicketResult } from './link-choice';
import { itemChoice, linkGroups, type LinkItem } from './link-groups';
import {
  type ChatResult,
  type Linked,
  linkedId,
  type LinkOffer,
  listed,
  offered,
  type TodoResult,
} from './offer';
import { useLinkSearch } from './useLinkSearch';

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

type Group = { name: string; kind: LinkKind; rows: Row[] };

const ICON = { size: 16, 'aria-hidden': true } as const;

const chatDetail = (chat: ChatResult) =>
  `${chat.repository?.split('/').at(-1) ?? 'General chat'} · ${relativeTime(chat.updatedAt)}`;

const todoRow = (todo: TodoResult): Omit<Row, 'id' | 'choice'> => ({
  icon: <ListTodo {...ICON} />,
  title: todo.title,
  aside: todo.dueAt && <span className="link-picker-aside">{displayTime(todo.dueAt)}</span>,
});

const eventRow = (event: PlanningEvent): Omit<Row, 'id' | 'choice'> => ({
  icon: <CalendarDays {...ICON} />,
  title: event.title,
  aside: (
    <span className="link-picker-aside">
      {event.allDay ? `${displayDay(event.start)}, all day` : displayTime(event.start)}
    </span>
  ),
});

const chatRow = (chat: ChatResult): Omit<Row, 'id' | 'choice'> => ({
  icon: <MessageSquare {...ICON} />,
  title: chat.summary,
  aside: <span className="link-picker-aside">{chatDetail(chat)}</span>,
});

const ticketRow = (ticket: TicketResult): Omit<Row, 'id' | 'choice'> => ({
  icon: <SquareKanban {...ICON} />,
  code: ticket.key,
  title: ticket.summary,
  aside: ticket.status && (
    <JiraStatus status={ticket.status} category={ticket.statusCategory} inline />
  ),
});

const pullRow = (pull: PullResult): Omit<Row, 'id' | 'choice'> => ({
  icon: <GitPullRequest {...ICON} />,
  code: pullName(pull),
  title: pull.title,
  aside: pull.state && pull.draft !== undefined && (
    <PullStatus pull={{ ...pull, state: pull.state, draft: pull.draft }} />
  ),
});

const projectRow = (project: Project): Omit<Row, 'id' | 'choice'> => ({
  icon: <ProjectIcon project={project} />,
  title: project.name,
});

const urlRow = (url: string): Omit<Row, 'id' | 'choice'> => ({
  icon: <Link2 {...ICON} />,
  title: `Link ${url}`,
});

const itemRow = (item: LinkItem) => {
  switch (item.kind) {
    case 'todo':
      return todoRow(item.todo);
    case 'event':
      return eventRow(item.event);
    case 'chat':
      return chatRow(item.chat);
    case 'ticket':
      return ticketRow(item.ticket);
    case 'pull':
      return pullRow(item.pull);
    case 'project':
      return projectRow(item.project);
    case 'url':
      return urlRow(item.url);
  }
};

const row = (item: LinkItem): Row => {
  const choice = itemChoice(item);

  return { id: linkedId(choice), choice, ...itemRow(item) };
};

// Every group the picker shows for what's typed: local lists filtered here, searches as found.
const useGroups = (offer: LinkOffer, query: string) => {
  const kinds = new Set(offered(offer).map(({ kind }) => kind));

  const search = useLinkSearch(query, {
    work: kinds.has('ticket'),
    pulls: kinds.has('pull'),
    events: kinds.has('event'),
    projects: kinds.has('project'),
  });

  const groups: Group[] = linkGroups(offer, query, search).map(({ name, kind, items }) => ({
    name,
    kind,
    rows: items.map(row),
  }));

  return { groups, searching: search.searching };
};

const ids = (kind: LinkKind, linked: Linked) => (linked[kind] ?? []).map((id) => `${kind}:${id}`);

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

export type LinkSearchProps = {
  offer: LinkOffer;
  linked: Linked;
  onLink: (choice: LinkChoice) => void;
  onUnlink: (choice: LinkChoice) => void;
  /** Kinds the place holds one of, so picking another replaces it, as a radio would. */
  single?: readonly LinkKind[];
  /** What's linked in a way this place can't take off, like a todo linked through its event. */
  locked?: Linked;
  /** Kinds that can take no more links, so only their linked rows can be picked. */
  full?: readonly LinkKind[];
};

// Rows that can't be picked: what's locked, and anything not linked yet of a kind that's full.
const disabledKeys = (groups: Group[], { linked, locked = {}, full = [] }: LinkSearchProps) => {
  const fullRows = groups
    .filter(({ kind }) => full.includes(kind))
    .flatMap(({ kind, rows }) => {
      const chosen = ids(kind, linked);

      return rows.map(({ id }) => id).filter((id) => !chosen.includes(id));
    });

  const lockedRows = Object.entries(locked).flatMap(([kind, values]) =>
    (values ?? []).map((id) => `${kind}:${id}`),
  );

  return [...lockedRows, ...fullRows];
};

// A section's selection changed by one row: the one now picked, or the one taken off.
const toggle = (
  { kind, rows }: Group,
  keys: Selection,
  { linked, onLink, onUnlink }: LinkSearchProps,
) => {
  if (keys === 'all') return;

  const chosen = ids(kind, linked);
  const added = rows.find(({ id }) => keys.has(id) && !chosen.includes(id));
  const removed = rows.find(({ id }) => chosen.includes(id) && !keys.has(id));

  if (added) onLink(added.choice);
  else if (removed) onUnlink(removed.choice);
};

// One search over everything a place can link, grouped, where each row links or unlinks in place
// and the picker stays open, so a ticket's pull requests can all be ticked at once.
export const LinkSearch: FC<LinkSearchProps> = (props) => {
  const { offer, linked, single = [] } = props;
  const [query, setQuery] = useState('');
  const { groups, searching } = useGroups(offer, query);
  const disabled = disabledKeys(groups, props);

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
        shouldCloseOnSelect={false}
        renderEmptyState={() => (
          <p className="picker-note">{searching ? 'Searching…' : 'Nothing matches.'}</p>
        )}
      >
        {groups.map((group) => (
          <MenuSection
            key={group.name}
            selectionMode={single.includes(group.kind) ? 'single' : 'multiple'}
            selectedKeys={ids(group.kind, linked)}
            onSelectionChange={(keys) => toggle(group, keys, props)}
          >
            <Header>{group.name}</Header>
            <Collection items={group.rows} dependencies={[linked, props.locked, props.full]}>
              {(row) => (
                <MenuItem
                  id={row.id}
                  textValue={`${row.code ?? ''} ${row.title}`.trim()}
                  isDisabled={disabled.includes(row.id)}
                >
                  {({ isSelected }) => <LinkRow row={row} linked={isSelected} />}
                </MenuItem>
              )}
            </Collection>
          </MenuSection>
        ))}
      </Menu>
    </Autocomplete>
  );
};
