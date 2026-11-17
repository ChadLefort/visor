import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ARCHIVED_KEYS_MAX,
  type ArchivedPage,
  type ArchiveRequest,
  isArchived,
} from '@visor/shared/archive';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { isChat, type Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { hc } from 'hono/client';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useEffect, useRef } from 'react';

import type { ArchiveApp } from '@/server/archive/route';
import { DASHBOARD_KEY, snapshotKey } from '@/web/data/query-keys';
import { snapshotOptions } from '@/web/data/snapshots';
import { refreshDashboard, updateDashboard } from '@/web/data/update-dashboard';

export const archiveApi = hc<ArchiveApp>('/api').conversations;

/** The sidebar's Archived list, a page at a time. Every archived read sits under `['archived']`. */
export const ARCHIVED_KEY = ['archived'] as const;

/** The Board's Archived list, which holds tickets only. */
const ARCHIVED_TICKETS_KEY = ['archived', 'tickets'] as const;

type ArchivedPages = InfiniteData<ArchivedPage, string>;

type ArchivedFilter = {
  q?: string;
  keys?: string[];
  linked?: string;
  kind?: 'tickets';
  limit?: string;
};

const readArchived = (query: ArchivedFilter & { cursor?: string }, signal: AbortSignal) =>
  call(archiveApi.archived.$get({ query }, { init: { signal } }));

/** The archived list a page at a time; `kind` keeps the Board's to tickets. */
export const archivedListOptions = (kind?: 'tickets') =>
  infiniteQueryOptions({
    queryKey: kind ? ARCHIVED_TICKETS_KEY : ARCHIVED_KEY,
    queryFn: ({ pageParam, signal }) =>
      readArchived(
        { ...(pageParam ? { cursor: pageParam } : {}), ...(kind ? { kind } : {}) },
        signal,
      ),
    // The first page has no cursor.
    initialPageParam: '',
    getNextPageParam: (page: ArchivedPage) => page.next,
  });

/** Archived conversations matching a filter, the first page of them, while it has something to ask. */
export const useArchivedMatches = (filter: { q?: string; linked?: string; limit?: number }) => {
  const q = filter.q?.trim();

  const query = {
    ...(q ? { q } : {}),
    ...(filter.linked ? { linked: filter.linked } : {}),
    ...(filter.limit ? { limit: String(filter.limit) } : {}),
  };

  return useQuery({
    queryKey: [...ARCHIVED_KEY, 'match', query],
    queryFn: ({ signal }) => readArchived(query, signal),
    enabled: Boolean(q || filter.linked),
    select: (page) => page.items,
  });
};

// The archived conversations among `keys` the dashboard doesn't list, a few dozen a request.
const lookupQueries = (dashboard: Dashboard | undefined, keys: readonly string[]) => {
  const open = new Set(conversationsOf(dashboard).map((item) => item.key));
  const missing = dashboard ? [...new Set(keys)].filter((key) => !open.has(key)).sort() : [];
  const chunks: string[][] = [];

  for (let start = 0; start < missing.length; start += ARCHIVED_KEYS_MAX)
    chunks.push(missing.slice(start, start + ARCHIVED_KEYS_MAX));

  return chunks.map((chunk) => ({
    queryKey: [...ARCHIVED_KEY, 'keys', ...chunk],
    queryFn: ({ signal }: { signal: AbortSignal }) => readArchived({ keys: chunk }, signal),
  }));
};

/**
 * The archived conversations among `keys`, read by name a few dozen at a time, for a page that
 * links to them, like a to-do's chats. Keys the dashboard has are left to it.
 */
export const useArchivedLookup = (dashboard: Dashboard | undefined, keys: readonly string[]) =>
  useQueries({
    queries: lookupQueries(dashboard, keys),
    combine: (results) => results.flatMap((result) => result.data?.items ?? []),
  });

/** Every answer about which conversations the board still has sits under this. */
const EXIST_KEY = ['conversations', 'exist'] as const;

const askExist = async (keys: string[], signal: AbortSignal) => {
  const asked = Date.now();
  const answer = await call(archiveApi.exist.$get({ query: { keys } }, { init: { signal } }));
  const kept = new Set(answer.keys);

  return { asked, of: keys.length, gone: keys.filter((key) => !kept.has(key)) };
};

/**
 * Which of `keys` the backend's board no longer has, asked a few dozen at a time, with when the
 * oldest answer was asked; undefined until every part has answered. Only this says a conversation
 * is gone: one the dashboard doesn't list may be archived, or brought back on another device.
 */
export const useGoneConversations = (keys: readonly string[]) => {
  const asked = [...new Set(keys)].sort();
  const chunks: string[][] = [];

  for (let start = 0; start < asked.length; start += ARCHIVED_KEYS_MAX)
    chunks.push(asked.slice(start, start + ARCHIVED_KEYS_MAX));

  return useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: [...EXIST_KEY, ...chunk],
      queryFn: ({ signal }: { signal: AbortSignal }) => askExist(chunk, signal),
      staleTime: 0,
    })),
    combine: (results) => {
      const answers = results.flatMap((result) => (result.isSuccess ? [result.data] : []));

      if (answers.length < results.length) return undefined;

      return {
        asked: Math.min(...answers.map((answer) => answer.asked)),
        of: answers.reduce((sum, answer) => sum + answer.of, 0),
        keys: new Set(answers.flatMap((answer) => answer.gone)),
      };
    },
  });
};

/** The dashboard's conversations, with the archived ones among `keys` after them. */
export const useConversationsWith = (dashboard: Dashboard | undefined, keys: readonly string[]) => [
  ...conversationsOf(dashboard),
  ...useArchivedLookup(dashboard, keys),
];

/**
 * Reads the archived lists again when the dashboard's count of them changes, as when another device
 * archives one or one comes back on its own.
 */
export const useArchivedRefresh = (count: number | undefined) => {
  const client = useQueryClient();
  const seen = useRef(count);

  useEffect(() => {
    if (count === undefined || seen.current === count) return;

    seen.current = count;
    void client.invalidateQueries({ queryKey: ARCHIVED_KEY });
  }, [client, count]);
};

// Every archived row the page has read: the lists' pages, search matches and look-ups by key.
const archivedRowsOf = (client: QueryClient) =>
  client
    .getQueriesData<ArchivedPages | ArchivedPage>({ queryKey: ARCHIVED_KEY })
    .flatMap(([, data]) => {
      if (!data) return [];

      return 'pages' in data ? data.pages.flatMap((page) => page.items) : data.items;
    });

/** A conversation the page has read, open or archived, for one the dashboard may not list. */
export const cachedConversation = (client: QueryClient, key: string) =>
  conversationsOf(client.getQueryData<Dashboard>(DASHBOARD_KEY)).find((item) => item.key === key) ??
  archivedRowsOf(client).find((item) => item.key === key) ??
  client.getQueryData<ConversationSnapshot>(snapshotKey(key))?.ticket;

/**
 * A conversation's row: the dashboard's, or for an open conversation it doesn't list, like an
 * archived one, the ticket its page already read. It reads nothing itself.
 */
export const useConversationRow = (dashboard: Dashboard | undefined, key: string | undefined) => {
  const listed = conversationsOf(dashboard).find((item) => item.key === key);

  const { data } = useQuery({
    ...snapshotOptions(key ?? ''),
    enabled: false,
    select: (snapshot) => snapshot.ticket,
  });

  return listed ?? (key ? data : undefined);
};

const showArchived = ({ archivedAt: _archivedAt, ...item }: Ticket, archivedAt?: string): Ticket =>
  archivedAt ? { ...item, archivedAt } : item;

// The list's first page gains the row, newest first, or every page loses it.
const intoPages = (pages: ArchivedPages, item: Ticket, archived: boolean): ArchivedPages => {
  const listed = pages.pages.some((page) => page.items.some((row) => row.key === item.key));
  const step = archived === listed ? 0 : archived ? 1 : -1;

  return {
    ...pages,
    pages: pages.pages.map((page, index) => {
      const items = page.items.filter((row) => row.key !== item.key);

      return {
        ...page,
        items: archived && index === 0 ? [item, ...items] : items,
        total: page.total + step,
      };
    }),
  };
};

const intoDashboard = (dashboard: Dashboard, item: Ticket, archived: boolean): Dashboard => {
  const before = conversationsOf(dashboard).find((row) => row.key === item.key);
  const without = (rows: Ticket[]) => rows.filter((row) => row.key !== item.key);
  const browser = before?.browser;

  // A row the dashboard lists says whether it was archived; one it doesn't list was.
  const changed = (before ? isArchived(before) : true) !== archived;
  const step = changed ? (archived ? 1 : -1) : 0;

  // As the backend keeps it, a conversation with its browser open stays, marked archived, so its
  // tabs keep their pages.
  const shown = archived && !browser ? [] : [browser ? { ...item, browser } : item];

  // A row that stays keeps its place; one that comes back goes first, as the newest.
  const placed = (rows: Ticket[]) =>
    before && shown.length
      ? rows.map((row) => (row.key === item.key ? (shown[0] ?? row) : row))
      : [...shown, ...without(rows)];

  return {
    ...dashboard,
    tickets: isChat(item) ? without(dashboard.tickets) : placed(dashboard.tickets),
    chats: isChat(item) ? placed(dashboard.chats ?? []) : without(dashboard.chats ?? []),
    archivedCount: dashboard.archivedCount + step,
    archivedTickets: dashboard.archivedTickets + (isChat(item) ? 0 : step),
  };
};

/**
 * Moves one conversation the server just archived or brought back between the dashboard and the
 * archived lists, each by its exact key, and marks its open page.
 */
const moveConversation = (client: QueryClient, item: Ticket) => {
  const archived = isArchived(item);

  updateDashboard(client, (dashboard) => intoDashboard(dashboard, item, archived));

  for (const key of isChat(item) ? [ARCHIVED_KEY] : [ARCHIVED_KEY, ARCHIVED_TICKETS_KEY])
    client.setQueryData<ArchivedPages>(key, (pages) => pages && intoPages(pages, item, archived));

  client.setQueryData<ConversationSnapshot>(
    snapshotKey(item.key),
    (snapshot) =>
      snapshot && { ...snapshot, ticket: showArchived(snapshot.ticket, item.archivedAt) },
  );
};

const archiveOne = (input: ArchiveRequest) => call(archiveApi.archive.$post({ json: input }));

/**
 * Archives or brings back one conversation or several. Each answer moves its row between the
 * dashboard and the archived list; a failure reads the dashboard again, since the others may have
 * landed.
 */
export const useArchiveConversations = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (requests: readonly ArchiveRequest[]) => Promise.all(requests.map(archiveOne)),
    onSuccess: (answers) => {
      for (const { key, archivedAt } of answers) {
        const item = cachedConversation(client, key);

        if (item) moveConversation(client, showArchived(item, archivedAt));
      }
    },
    onSettled: (_answers, error) => refreshDashboard(client, { streamed: !error }),
  });
};

const archiveLabel = (ticket: Pick<Ticket, 'archivedAt'>) =>
  isArchived(ticket) ? 'Unarchive' : 'Archive';

export const archiveMenuItem = (
  ticket: Pick<Ticket, 'key' | 'archivedAt'>,
  setArchived: (requests: readonly ArchiveRequest[]) => void,
  pending = false,
): ContextMenuItem & Required<Pick<ContextMenuItem, 'icon' | 'onAction'>> => {
  const archived = isArchived(ticket);

  return {
    id: archived ? 'unarchive' : 'archive',
    label: archiveLabel(ticket),
    icon: archived ? ArchiveRestore : Archive,
    isDisabled: pending,
    onAction: () => setArchived([{ key: ticket.key, archived: !archived }]),
  };
};
