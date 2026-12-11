import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { matchesConversation } from '@visor/shared/chats/archive';
import type { ArchivedPage, ArchivedQuery } from '@visor/shared/chats/archive';
import { chatTickets } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { withCompletionView } from '@visor/shared/home/completion-views';
import type { Project } from '@visor/shared/projects/projects';

import { readArchiveMarks } from '~/server/archive/archive';
import { readSurfaceReplies, withSurfaceReply } from '~/server/chats/surface-replies';
import { readTickets } from '~/server/conversations/tickets';
import { ownerView } from '~/server/dashboard/board';
import { readCompletionViews } from '~/server/notices/cleared';
import { keysetPage } from '~/server/paging/keyset';
import type { ConversationReuse } from '~/server/runtime/commits';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { pullRequestsOf } from '~/server/workflow/pulls';
import type { ReadWorkflows } from '~/server/workflow/transitions';

export type ArchivedSources = FeatureContext & {
  workflows: ReadWorkflows;
  projects: () => Promise<readonly Pick<Project, 'path' | 'name'>[]>;
  reuse?: () => ConversationReuse<Ticket>;
};

type Row = { key: string; id: ConversationId; at: string };

const pageOrder = (page: Row[]) => {
  const order = new Map(page.map((row, index) => [row.key, index]));

  return (a: { key: string }, b: { key: string }) =>
    (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0);
};

const worksOn = (item: StoredItem, linked: string) =>
  (item.source === 'jira' && item.key === linked) ||
  chatTickets(item).some(({ key }) => key === linked) ||
  pullRequestsOf(item).some((pull) => pull.url === linked);

const matches = (
  item: StoredItem,
  { q, linked }: ArchivedQuery,
  projectName: (path: string) => string | undefined,
) => {
  const text = q?.trim();
  const repository = item.sourceRepo ?? item.repository;

  return (
    !(linked && !worksOn(item, linked)) &&
    !(text && !matchesConversation({ ...item, repository }, text, projectName))
  );
};

const matching = async (
  tx: Tx,
  rows: Row[],
  query: ArchivedQuery,
  projectName: (path: string) => string | undefined,
) => {
  if (!query.q?.trim() && !query.linked) return rows;

  const kept: Row[] = [];

  for (const row of rows) {
    const { item } = await tx.doc(ItemDoc, row.id);

    if (item && matches(item, query, projectName)) kept.push(row);
  }

  return kept;
};

export const readArchivedPage = async (
  sources: ArchivedSources,
  query: ArchivedQuery,
): Promise<ArchivedPage> => {
  const conversation = sources.root();

  const [workflowOf, projects, views, replies] = await Promise.all([
    sources.workflows(),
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
    const { page, next } = keysetPage(rows, (row) => row, query);

    const tickets = await readTickets(
      tx,
      Object.fromEntries(page.map((row) => [row.key, row.id])),
      workflowOf,
      sources.reuse?.(),
    );

    const items = (await ownerView(tx, conversation.id, tickets))
      .filter((ticket) => ticket.archivedAt)
      .map((ticket) => withSurfaceReply(withCompletionView(ticket, views), replies))
      .sort(pageOrder(page));

    return { items, total: rows.length, ...(next ? { next } : {}) };
  }, sources.context);
};
