import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { type ArchivedPage, type ArchivedQuery, matchesConversation } from '@visor/shared/archive';
import { withCompletionView } from '@visor/shared/completion-views';
import { isChatKind, type Project } from '@visor/shared/types';
import type { WorkflowConfig } from '@visor/shared/workflow-config';

import { readArchiveMarks } from '@/server/archive/archive';
import { readSurfaceReplies, withSurfaceReply } from '@/server/chats/surface-replies';
import { readTickets } from '@/server/conversations/tickets';
import { ownerView } from '@/server/dashboard/board';
import { readCompletionViews } from '@/server/notices/cleared';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { BoardDoc, ItemDoc, type StoredItem, ticketId } from '@/server/workflow/documents';
import { pullRequestsOf } from '@/server/workflow/pulls';

export type ArchivedSources = FeatureContext & {
  workflow: () => Promise<WorkflowConfig>;
  projects: () => Promise<readonly Pick<Project, 'path' | 'name'>[]>;
};

type Row = { key: string; id: ConversationId; at: string };

// The cursor is the last row's archive time and key; an ISO time has no space in it.
const cursorOf = ({ at, key }: Pick<Row, 'at' | 'key'>) => `${at} ${key}`;

// One plain code-unit order for sorting and for the cursor, so a page that ends among rows
// archived in the same millisecond picks up exactly where it stopped.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const newestFirst = (a: Pick<Row, 'at' | 'key'>, b: Pick<Row, 'at' | 'key'>) =>
  compare(b.at, a.at) || compare(a.key, b.key);

const after = (cursor: string) => {
  const space = cursor.includes(' ') ? cursor.indexOf(' ') : cursor.length;
  const last = { at: cursor.slice(0, space), key: cursor.slice(space + 1) };

  return (row: Pick<Row, 'at' | 'key'>) => newestFirst(row, last) > 0;
};

/**
 * One page of rows, newest archived first, after the cursor a previous page gave, and the cursor
 * for the page after it while there is one.
 */
export const pageOf = <R extends Pick<Row, 'at' | 'key'>>(
  rows: readonly R[],
  { cursor, limit }: Pick<ArchivedQuery, 'cursor' | 'limit'>,
) => {
  const sorted = rows.toSorted(newestFirst);
  const start = cursor ? sorted.findIndex(after(cursor)) : 0;
  const page = start < 0 ? [] : sorted.slice(start, start + limit);
  const last = page.at(-1);
  const more = start >= 0 && start + limit < sorted.length;

  return { page, next: more && last ? cursorOf(last) : undefined };
};

const pageOrder = (page: Row[]) => {
  const order = new Map(page.map((row, index) => [row.key, index]));

  return (a: { key: string }, b: { key: string }) =>
    (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0);
};

// A Jira run is its issue; anything else works on an issue or pull request through a link or a part.
const worksOn = (item: StoredItem, linked: string) =>
  (item.source === 'jira' && item.key === linked) ||
  item.linkedTicket?.key === linked ||
  pullRequestsOf(item).some((pull) => pull.url === linked);

const matches = (
  item: StoredItem,
  { q, kind, linked }: ArchivedQuery,
  projectName: (path: string) => string | undefined,
) => {
  const text = q?.trim();
  const repository = item.sourceRepo ?? item.repository;

  return (
    !(kind === 'tickets' && isChatKind(item.kind)) &&
    !(linked && !worksOn(item, linked)) &&
    !(text && !matchesConversation({ ...item, repository }, text, projectName))
  );
};

// Which archived conversations match, by each one's item alone, without reading its history.
const matching = async (
  tx: Tx,
  rows: Row[],
  query: ArchivedQuery,
  projectName: (path: string) => string | undefined,
) => {
  if (!query.q?.trim() && !query.kind && !query.linked) return rows;

  const kept: Row[] = [];

  for (const row of rows) {
    const { item } = await tx.doc(ItemDoc, row.id);

    if (item && matches(item, query, projectName)) kept.push(row);
  }

  return kept;
};

/**
 * A page of archived conversations, most recently archived first, read whole for that page only.
 * One whose mark it has outgrown, as when it needs the owner again, comes back here as it would on
 * the dashboard, so it isn't listed.
 */
export const readArchivedPage = async (
  sources: ArchivedSources,
  query: ArchivedQuery,
): Promise<ArchivedPage> => {
  const conversation = sources.root();

  const [workflow, projects, views, replies] = await Promise.all([
    sources.workflow(),
    sources.projects(),
    readCompletionViews(sources),
    readSurfaceReplies(sources.harness(), conversation, sources.context),
  ]);

  const names = new Map(projects.map((project) => [project.path, project.name]));

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);
    const named = query.keys && new Set(query.keys);

    const candidates = Object.entries(await readArchiveMarks(tx, conversation.id)).flatMap(
      ([key, mark]): Row[] => {
        const id = ticketId(board, key);

        return id && (!named || named.has(key)) ? [{ key, id, at: mark.at }] : [];
      },
    );

    const rows = await matching(tx, candidates, query, (path) => names.get(path));
    const { page, next } = pageOf(rows, query);

    const tickets = await readTickets(
      tx,
      Object.fromEntries(page.map((row) => [row.key, row.id])),
      workflow,
    );

    // Each row reads as the dashboard's would, its answer seen or unread and where it was heard.
    const items = (await ownerView(tx, conversation.id, tickets))
      .filter((ticket) => ticket.archivedAt)
      .map((ticket) => withSurfaceReply(withCompletionView(ticket, views), replies))
      .sort(pageOrder(page));

    return { items, total: rows.length, ...(next ? { next } : {}) };
  }, sources.context);
};
