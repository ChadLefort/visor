import { getLogger } from '@logtape/logtape';
import type { PaneOperation, PaneRequest, PaneResponse } from '@visor/shared/browser-pane-relay';
import type { BrowserTabInput } from '@visor/shared/conversation';
import type { LinkMember } from '@visor/shared/link';

import { PaneMissing } from '@/server/browser/desktop';
import { PaneRefusedError } from '@/server/link/pane';
import type { LinkService } from '@/server/link/service';

const logger = getLogger(['visor', 'browser', 'relay']);

type PaneLink = Pick<LinkService, 'view' | 'paneRequest'>;

type PaneBrowser = PaneResponse<'open'>['browser'];

/** A chat's pane on another computer: which one, and the last that computer said of it. */
type Placed = { host: string; browser?: PaneBrowser };

/** The operations a tool sends for a page. */
export type PageOperation = Exclude<PaneOperation, 'open' | 'state' | 'tab' | 'close'>;

export type PaneHost = { url: string; name: string };

// What the state operation takes at once.
const STATE_BATCH = 50;

const MAX_ADDRESS = 2048;

const PANE_MISSING =
  "The browser pane on the other computer didn't appear. Open this chat in that computer's Visor window, or set a Chrome endpoint.";

const chunks = <T>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

type Panes = {
  link: () => PaneLink;
  /** Each chat whose pane is on another computer. */
  placed: Map<string, Placed>;
  /** A linked instance other than this one, by its address. */
  member: (url: string) => LinkMember | undefined;
};

// The computers whose windows show this instance, one entry per open dashboard stream, oldest first.
const paneWindows = (member: Panes['member']) => {
  const hosts: string[] = [];

  return {
    connect: (address: string) => {
      if (address.length > MAX_ADDRESS || !URL.canParse(address) || !member(address)) return;

      let open = true;

      hosts.push(address);

      return () => {
        if (open) hosts.splice(hosts.lastIndexOf(address), 1);

        open = false;
      };
    },
    connected: (url: string) => hosts.includes(url) && member(url) !== undefined,
    newest: () => hosts.findLast((url) => member(url) !== undefined),
  };
};

// A pane the host no longer has is dropped here too, so the chat can open one elsewhere.
const request = async <O extends PaneOperation>(
  { link, placed }: Panes,
  host: string,
  operation: O,
  body: PaneRequest<NoInfer<O>> & { conversation: string },
  signal?: AbortSignal,
) => {
  try {
    return await link().paneRequest(host, operation, body, signal);
  } catch (error) {
    if (!(error instanceof PaneRefusedError) || error.refusal.code !== 'pane-missing') throw error;

    if (placed.get(body.conversation)?.host === host) placed.delete(body.conversation);

    throw new PaneMissing(PANE_MISSING, { cause: error });
  }
};

// What the host answered, unless the chat's pane changed while it was asked.
const remember = (
  placed: Panes['placed'],
  conversation: string,
  entry: Placed,
  browser: PaneBrowser | null,
) => {
  if (placed.get(conversation) !== entry) return;

  if (browser) placed.set(conversation, { host: entry.host, browser });
  else placed.delete(conversation);
};

const refreshHost = async (
  { link, placed }: Panes,
  host: string,
  conversations: string[],
  signal: AbortSignal,
) => {
  const asked = new Map(conversations.map((id) => [id, placed.get(id)]));

  for (const batch of chunks(conversations, STATE_BATCH)) {
    const { browsers } = await link().paneRequest(host, 'state', { conversations: batch }, signal);

    for (const conversation of batch) {
      const entry = asked.get(conversation);

      // A pane still opening isn't in the host's answer yet.
      if (entry && (browsers[conversation] || entry.browser))
        remember(placed, conversation, entry, browsers[conversation] ?? null);
    }
  }
};

// Asks each computer about the panes it has for this instance's chats; never fails.
const refreshPanes = async (panes: Panes, signal: AbortSignal) => {
  const byHost = new Map<string, string[]>();

  for (const [conversation, entry] of panes.placed) {
    // A computer that left the link keeps nothing of this instance's.
    if (!panes.member(entry.host)) {
      panes.placed.delete(conversation);
      continue;
    }

    byHost.set(entry.host, [...(byHost.get(entry.host) ?? []), conversation]);
  }

  await Promise.all(
    [...byHost].map(([host, conversations]) =>
      refreshHost(panes, host, conversations, signal).catch(() => {
        logger.debug('A pane on another computer could not be read; keeping the last answer.');
      }),
    ),
  );
};

// Shows the chat's pane on the host, then opens the address in it; answers the page's screen.
const openPane = async (
  panes: Panes,
  host: string,
  conversation: string,
  url: string | undefined,
  signal: AbortSignal,
) => {
  const previous = panes.placed.get(conversation);
  const entry = previous?.host === host ? previous : { host };

  panes.placed.set(conversation, entry);

  try {
    const { browser, screen } = await request(
      panes,
      host,
      'open',
      { conversation, ...(url ? { url } : {}) },
      signal,
    );

    remember(panes.placed, conversation, entry, browser);

    return screen;
  } catch (error) {
    // A pane that never opened leaves nothing behind.
    if (panes.placed.get(conversation) === entry && !entry.browser)
      panes.placed.delete(conversation);

    throw error;
  }
};

const changeTab = async (
  panes: Panes,
  conversation: string,
  change: BrowserTabInput,
  signal: AbortSignal,
) => {
  const entry = panes.placed.get(conversation);

  if (!entry) throw new Error('That tab is not part of this browser.');

  const { browser } = await request(panes, entry.host, 'tab', { conversation, ...change }, signal);

  remember(panes.placed, conversation, entry, browser);
};

// Forgets the chat's pane here even when its computer doesn't answer.
const closePane = async ({ link, placed }: Panes, conversation: string) => {
  const entry = placed.get(conversation);

  placed.delete(conversation);

  if (!entry) return;

  await link()
    .paneRequest(entry.host, 'close', { conversation })
    .catch(() => {
      logger.warning("A pane on another computer couldn't be closed.");
    });
};

const memberOf = (link: () => PaneLink) => (url: string) => {
  const view = link().view();

  return view.linked && url !== view.self
    ? view.members.find((item) => item.url === url)
    : undefined;
};

// The chat's pane as the board shows it, with the computer it's on.
const shownPane = ({ placed, member }: Panes, conversation: string) => {
  const entry = placed.get(conversation);
  const name = entry?.browser && member(entry.host)?.name;

  return entry?.browser && name !== undefined ? { ...entry.browser, host: { name } } : undefined;
};

/**
 * Browser panes on other linked computers whose windows show this instance's page. Each window's
 * dashboard stream names its computer while it's open, and a chat's pane stays on the computer it
 * opened on while that window is connected.
 */
export const createRelayedPanes = ({ link }: { link: () => PaneLink }) => {
  const driven = new Map<string, number>();
  const member = memberOf(link);
  let refreshing: Promise<void> | undefined;
  const panes: Panes = { link, placed: new Map(), member };
  const { placed } = panes;
  const windows = paneWindows(member);

  const hostFor = (conversation: string) => {
    const current = placed.get(conversation)?.host;

    return current && windows.connected(current) ? current : windows.newest();
  };

  return {
    /** Called while a window's dashboard stream names its computer; returns the release. */
    connect: windows.connect,
    available: () => windows.newest() !== undefined,
    /**
     * Where the chat's pane goes on another computer: there when it already is, or when this
     * instance has no window of its own.
     */
    placement: (conversation: string, ownWindow: boolean): PaneHost | undefined => {
      if (ownWindow && !placed.has(conversation)) return;

      const url = hostFor(conversation);
      const name = url && member(url)?.name;

      return url && name !== undefined ? { url, name } : undefined;
    },
    get: (conversation: string) => {
      const shown = shownPane(panes, conversation);
      const at = driven.get(conversation);

      return shown && { ...shown, ...(at !== undefined && { driven: at }) };
    },
    open: async (conversation: string, url: string | undefined, signal: AbortSignal) => {
      const host = hostFor(conversation);

      if (!host) throw new PaneMissing(PANE_MISSING);

      return openPane(panes, host, conversation, url, signal);
    },
    changeTab: (conversation: string, change: BrowserTabInput, signal: AbortSignal) =>
      changeTab(panes, conversation, change, signal),
    stop: async (conversation: string) => {
      driven.delete(conversation);
      await closePane(panes, conversation);
    },
    /** Asks the computers about their panes, sharing a look that's still out; never fails. */
    refresh: (signal: AbortSignal) =>
      (refreshing ??= refreshPanes(panes, signal).finally(() => {
        refreshing = undefined;
      })),
    /** Runs a page operation on the chat's pane on that computer. */
    run: async <O extends PageOperation>(
      host: string,
      operation: O,
      body: PaneRequest<NoInfer<O>> & { conversation: string },
      signal?: AbortSignal,
    ) => {
      driven.set(body.conversation, Date.now());

      return request(panes, host, operation, body, signal);
    },
    /** When one of the chat's tools last drove its pane. */
    driven: (conversation: string) => driven.get(conversation),
  };
};

export type RelayedPanes = ReturnType<typeof createRelayedPanes>;

/** What a chat's tools reach a pane on another computer through. */
export type PaneRelay = {
  host: PaneHost;
  conversation: string;
  run: <O extends PageOperation>(
    operation: O,
    body: PaneRequest<NoInfer<O>> & { conversation: string },
    signal?: AbortSignal,
  ) => Promise<PaneResponse<O>>;
  open: (url: string, signal?: AbortSignal) => Promise<string>;
};
