import { Picker } from '@visor/cli-shared/popup/Picker';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { pullStatusLabel } from '@visor/shared/github/github-stage';
import type { LinkChoice, LinkKind } from '@visor/shared/link-picker/link-choice';
import { itemChoice, linkGroups } from '@visor/shared/link-picker/link-groups';
import type { LinkItem } from '@visor/shared/link-picker/link-groups';
import { linkedId, linkPrompt, linkTitle } from '@visor/shared/link-picker/offer';
import type { LinkOffer } from '@visor/shared/link-picker/offer';
import { dueLabel } from '@visor/shared/todos/todo-dates';
import { useState } from 'react';

import { eventTime } from '../planning/event-time';
import { choiceName } from './choice-name';
import { useLinkSearch } from './useLinkSearch';

const linkMark = (hex: CliColors, kind: LinkKind) => {
  const looks: Record<LinkKind, { icon: string; color: string }> = {
    ticket: { icon: icons.jira, color: providerColors.jira },
    pull: { icon: icons.pullRequest, color: hex.purple },
    todo: { icon: icons.checklist, color: hex.info },
    event: { icon: icons.calendar, color: hex.info },
    chat: { icon: icons.chat, color: hex.primary },
    project: { icon: icons.folder, color: hex.blue },
    url: { icon: icons.globe, color: hex.blue },
  };

  return looks[kind];
};

const LinkMark = ({ kind }: { kind: LinkKind }) => {
  const { icon, color } = linkMark(useHex(), kind);

  return <span fg={color}>{icon}</span>;
};

const itemDetail = (item: LinkItem) => {
  switch (item.kind) {
    case 'ticket':
      return item.ticket.status;
    case 'pull': {
      const { state, draft = false } = item.pull;

      return state && pullStatusLabel({ ...item.pull, state, draft });
    }
    case 'todo':
      return dueLabel(item.todo)?.label;
    case 'event':
      return eventTime(item.event);
    case 'project':
      return item.project.path;
    default:
      return undefined;
  }
};

type Row = {
  choice: LinkChoice;
  id: string;
  group: string;
  label: string;
  detail?: string;
  isOld?: boolean;
};

const foundRow = (item: LinkItem, group: string): Row => {
  const choice = itemChoice(item);
  const title = item.kind === 'pull' ? item.pull.title : undefined;

  return {
    choice,
    id: linkedId(choice),
    group,
    label: choiceLabel(choice, title),
    detail: itemDetail(item),
  };
};

const choiceLabel = (choice: LinkChoice, title?: string, among?: readonly LinkChoice[]) =>
  [choiceName(choice, among), choice.kind === 'ticket' ? choice.summary : title]
    .filter(Boolean)
    .join('  ');

const linkedRow = (choice: LinkChoice, among: readonly LinkChoice[]): Row => ({
  choice,
  id: linkedId(choice),
  group: 'Linked',
  label: choiceLabel(choice, undefined, among),
});

const useRows = (offer: LinkOffer, linked: readonly LinkChoice[], query: string) => {
  const { found, isOld, searching, error } = useLinkSearch(offer, query);

  const results = linkGroups(offer, query, found).flatMap(({ name, items }) =>
    items.map((item) => ({ ...foundRow(item, name), isOld: isOld(item) })),
  );

  const linkedNow = linked.map((choice) => linkedRow(choice, linked));
  const [opened] = useState(linkedNow);
  const isIn = (rows: readonly Row[], { id }: Row) => rows.some((row) => row.id === id);

  const rows = query.trim()
    ? results
    : [
        ...opened,
        ...linkedNow.filter((row) => !isIn(opened, row) && !isIn(results, row)),
        ...results.filter((row) => !isIn(opened, row)),
      ];

  return {
    rows: rows.map((row) => ({ ...row, isLinked: isIn(linkedNow, row) })),
    empty: searching ? 'Searching...' : (error?.message ?? 'Nothing matches.'),
  };
};

type LinkSearchProps = {
  about?: string;
  offer: LinkOffer;
  linked: readonly LinkChoice[];
  onLink: (choice: LinkChoice) => void;
  onUnlink: (choice: LinkChoice) => void;
  onLeave: () => void;
};

export const LinkSearch = ({
  about,
  offer,
  linked,
  onLink,
  onUnlink,
  onLeave,
}: LinkSearchProps) => {
  const [query, setQuery] = useState('');
  const { rows, empty } = useRows(offer, linked, query);

  return (
    <Picker
      title={linkTitle(offer)}
      about={about}
      wide
      typing={{ icon: icons.search, placeholder: linkPrompt(offer), onText: setQuery }}
      empty={empty}
      onLeave={onLeave}
      items={rows.map(({ id, label, group, detail, choice, isLinked, isOld }) => ({
        id,
        label,
        group,
        isOld,
        detail: isLinked ? 'Linked' : detail,
        current: isLinked,
        mark: <LinkMark kind={choice.kind} />,
        run: () => (isLinked ? onUnlink : onLink)(choice),
      }))}
    />
  );
};
