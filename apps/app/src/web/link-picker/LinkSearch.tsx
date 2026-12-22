import type {
  LinkChoice,
  LinkKind,
  PullResult,
  TicketResult,
} from '@visor/shared/link-picker/link-choice';
import { itemChoice, linkGroups } from '@visor/shared/link-picker/link-groups';
import type { LinkItem } from '@visor/shared/link-picker/link-groups';
import { linkedId, linkNoun, linkPrompt, offered } from '@visor/shared/link-picker/offer';
import type { ChatResult, Linked, LinkOffer, TodoResult } from '@visor/shared/link-picker/offer';
import type { Project } from '@visor/shared/projects/projects';
import type { PlanningEvent } from '@visor/shared/todos/planning';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input } from '@visor/ui/controls/controls';
import { displayDay, displayTime, relativeTime } from '@visor/ui/display-time';
import { GithubIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import { CalendarDays, Check, Link2, ListTodo, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import {
  Autocomplete,
  Collection,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  SearchField,
  Text,
} from 'react-aria-components';
import type { Selection } from 'react-aria-components';

import { ProjectIcon } from '~/web/chats/projects/ProjectIcon';
import { PullStatus } from '~/web/github/parts';
import { JiraStatus } from '~/web/jira/JiraStatus';
import { toggledKey } from '~/web/shared/toggled-key';

import { useLinkSearch } from './useLinkSearch';

const pullName = ({ repository, number }: PullResult) =>
  `${repository.split('/').at(-1) ?? repository}#${number}`;

type Row = {
  id: string;
  choice: LinkChoice;
  icon: ReactNode;
  code?: string;
  title: string;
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
  icon: <JiraIcon size={ICON.size} />,
  code: ticket.key,
  title: ticket.summary,
  aside: ticket.status && (
    <JiraStatus status={ticket.status} category={ticket.statusCategory} inline />
  ),
});

const pullRow = (pull: PullResult): Omit<Row, 'id' | 'choice'> => ({
  icon: <GithubIcon size={ICON.size} />,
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
  single?: readonly LinkKind[];
  locked?: Linked;
  full?: readonly LinkKind[];
};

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

const toggle = (
  { kind, rows }: Group,
  keys: Selection,
  { linked, onLink, onUnlink }: LinkSearchProps,
) => {
  const toggled = toggledKey(keys, ids(kind, linked));
  const row = rows.find(({ id }) => id === toggled?.key);

  if (toggled && row) (toggled.on ? onLink : onUnlink)(row.choice);
};

export const LinkSearch: FC<LinkSearchProps> = (props) => {
  const { offer, linked, single = [] } = props;
  const [query, setQuery] = useState('');
  const { groups, searching } = useGroups(offer, query);
  const disabled = disabledKeys(groups, props);

  const noun = linkNoun(offer);

  return (
    <Autocomplete inputValue={query} onInputChange={setQuery}>
      <SearchField className="picker-search field-ring" aria-label={`Search ${noun}`} autoFocus>
        <Input
          noPasswordManager
          placeholder={linkPrompt(offer)}
          onKeyDownCapture={keepDeleteKeys}
        />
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
