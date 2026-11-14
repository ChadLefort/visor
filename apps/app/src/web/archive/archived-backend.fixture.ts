import { ARCHIVED_PAGE, matchesConversation } from '@visor/shared/archive';
import { isChat, type Ticket } from '@visor/shared/types';

/** `count` archived chats, newest first, each with its own key and title. */
export const manyArchivedChats = (base: Ticket, count: number): Ticket[] =>
  Array.from({ length: count }, (_, index) => ({
    ...base,
    key: `chat-archived-${String(index).padStart(3, '0')}`,
    summary: `Archived chat ${index + 1}`,
    archivedAt: new Date(Date.UTC(2026, 10, 1, 12, 0, 0) - index * 60_000).toISOString(),
  }));

type ArchivedBackendOptions = {
  /** Every read after the first page fails, as when the server goes away. */
  moreFails?: () => boolean;
  /** The open rows an archive request can move into the list. */
  open?: readonly Ticket[];
};

/**
 * The archived list as the backend keeps it: `GET /api/conversations/archived` pages it newest
 * first, finds by `q` and `keys`, and `POST /api/conversations/archive` moves rows in and out.
 * `handle` answers those two and nothing else.
 */
export const archivedBackend = (
  initial: readonly Ticket[],
  options: ArchivedBackendOptions = {},
) => {
  let archived = [...initial];
  const requests: unknown[] = [];

  const page = (url: URL) => {
    const limit = Number(url.searchParams.get('limit') ?? ARCHIVED_PAGE);
    const start = Number(url.searchParams.get('cursor') ?? 0);
    const q = url.searchParams.get('q');
    const keys = url.searchParams.getAll('keys');
    const tickets = url.searchParams.get('kind') === 'tickets';

    const matching = archived.filter(
      (item) =>
        (!q || matchesConversation(item, q, () => undefined)) &&
        (!keys.length || keys.includes(item.key)) &&
        !(tickets && isChat(item)),
    );

    const items = matching.slice(start, start + limit);
    const next = start + limit < matching.length ? String(start + limit) : undefined;

    return { items, total: matching.length, ...(next ? { next } : {}) };
  };

  const archive = async (request: Request) => {
    const body = (await request.json()) as { key: string; archived: boolean };

    requests.push(body);

    if (!body.archived) {
      archived = archived.filter((item) => item.key !== body.key);

      return Response.json(body);
    }

    const archivedAt = new Date().toISOString();
    const item = options.open?.find((row) => row.key === body.key);

    if (item) archived = [{ ...item, archivedAt }, ...archived];

    return Response.json({ ...body, archivedAt });
  };

  const handle = (request: Request) => {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/api/conversations/archive')
      return archive(request);

    if (request.method !== 'GET' || url.pathname !== '/api/conversations/archived') return;

    if (url.searchParams.has('cursor') && options.moreFails?.())
      return Response.json({ error: 'The server is away.' }, { status: 503 });

    return Response.json(page(url));
  };

  return { handle, requests, archived: () => archived };
};
