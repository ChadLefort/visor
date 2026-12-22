import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { linkPrompt, linkTitle } from '@visor/shared/link-picker/offer';
import { useState } from 'react';

import { conversationActions } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import { Picker } from '../palette/Picker';
import { CHAT_LINKS, fixedLinks, foundRows, linkedRows } from './chat-links';
import type { LinkRow } from './chat-links';
import { useLinkSearch } from './useLinkSearch';

const LOOKS = {
  ticket: { icon: icons.jira, color: 'blue' },
  pull: { icon: icons.pullRequest, color: 'purple' },
} as const;

const useLinkRows = (ticket: Ticket, query: string) => {
  const search = useLinkSearch(query);
  const found = foundRows(query, search);
  const linked = linkedRows(ticket);
  const [opened] = useState(linked);
  const inOpened = (row: LinkRow) => opened.some(({ id }) => id === row.id);
  const inFound = (row: LinkRow) => found.some(({ id }) => id === row.id);

  const rows = query.trim()
    ? found
    : [
        ...opened,
        ...linked.filter((row) => !inOpened(row) && !inFound(row)),
        ...found.filter((row) => !inOpened(row)),
      ];

  return {
    rows,
    linked: new Set(linked.map(({ id }) => id)),
    empty: search.searching ? 'Searching...' : (search.error?.message ?? 'Nothing matches.'),
  };
};

type ChatLinksProps = { ticket: Ticket; onLeave: () => void };

export const ChatLinks = ({ ticket, onLeave }: ChatLinksProps) => {
  const hex = useHex();
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const [query, setQuery] = useState('');
  const { rows, linked, empty } = useLinkRows(ticket, query);
  const fixed = fixedLinks(ticket);

  const toggle = ({ id, change }: LinkRow) => {
    if (fixed.has(id)) {
      toast('A finished part opened this pull request, so it stays linked.', 'info');

      return;
    }

    run(() => conversationActions(chats, ticket.key).link(change(!linked.has(id))));
  };

  return (
    <Picker
      title={linkTitle(CHAT_LINKS)}
      about={ticket.summary}
      wide
      typing={{ icon: icons.search, placeholder: linkPrompt(CHAT_LINKS), onText: setQuery }}
      empty={empty}
      onLeave={onLeave}
      items={rows.map((row) => ({
        id: row.id,
        label: row.label,
        group: row.group,
        detail: linked.has(row.id) ? 'Linked' : row.detail,
        current: linked.has(row.id),
        mark: <span fg={hex[LOOKS[row.kind].color]}>{LOOKS[row.kind].icon}</span>,
        run: () => toggle(row),
      }))}
    />
  );
};
