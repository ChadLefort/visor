import { getLogger } from '@logtape/logtape';
import { PANE_STATE_BATCH } from '@visor/shared/browser/browser-pane-relay';
import type {
  PANE_OPERATIONS,
  PaneOperation,
  PaneRequest,
  PaneResponse,
} from '@visor/shared/browser/browser-pane-relay';
import type { BrowserTabInput } from '@visor/shared/chats/conversation';
import type { LinkMember } from '@visor/shared/link/link';

import { PaneMissing } from '~/server/browser/desktop';
import { PaneRefusedError } from '~/server/link/pane';
import type { LinkService } from '~/server/link/service';

import { PANE_MISSING } from './refusal-messages';

const logger = getLogger(['visor', 'browser', 'relay']);

type PaneLink = Pick<LinkService, 'view' | 'paneRequest'>;

type PaneBrowser = PaneResponse<'open'>['browser'];

type Placed = { host: string; browser?: PaneBrowser };

export type PageOperation = {
  [O in PaneOperation]: (typeof PANE_OPERATIONS)[O]['kind'] extends 'page' ? O : never;
}[PaneOperation];

export type PaneHost = { url: string; name: string };

const chunks = <T>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

type Panes = {
  link: () => PaneLink;
  placed: Map<string, Placed>;
  member: (url: string) => LinkMember | undefined;
};

const paneWindows = (member: Panes['member']) => {
  const hosts: string[] = [];

  return {
    connect: (address: string) => {
      if (!member(address)) return;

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

// A pane the host no longer has is dropped here too, so the chat can open one elsewhere. This is
// the one place a host's pane-missing becomes a PaneMissing.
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

const noPanes = (error: unknown): PaneResponse<'state'> => {
  if (
    error instanceof PaneRefusedError &&
    (error.refusal.code === 'off' || error.refusal.code === 'pane-missing')
  ) {
    return { browsers: {} };
  }

  throw error;
};

const refreshHost = async (
  { link, placed }: Panes,
  host: string,
  conversations: string[],
  signal: AbortSignal,
) => {
  const asked = new Map(conversations.map((id) => [id, placed.get(id)]));

  for (const batch of chunks(conversations, PANE_STATE_BATCH)) {
    const { browsers } = await link()
      .paneRequest(host, 'state', { conversations: batch }, signal)
      .catch(noPanes);

    for (const conversation of batch) {
      const entry = asked.get(conversation);

      // A pane still opening isn't in the host's answer yet.
      if (entry && (browsers[conversation] || entry.browser)) {
        remember(placed, conversation, entry, browsers[conversation] ?? null);
      }
    }
  }
};

const refreshPanes = async (panes: Panes, signal: AbortSignal) => {
  const byHost = new Map<string, string[]>();

  for (const [conversation, entry] of panes.placed) {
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

const openPane = async (
  panes: Panes,
  host: string,
  conversation: string,
  url: string | undefined,
  signal?: AbortSignal,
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
    if (panes.placed.get(conversation) === entry && !entry.browser) {
      panes.placed.delete(conversation);
    }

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

const shownPane = ({ placed, member }: Panes, conversation: string) => {
  const entry = placed.get(conversation);
  const name = entry?.browser && member(entry.host)?.name;

  return entry?.browser && name !== undefined ? { ...entry.browser, host: { name } } : undefined;
};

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

  const open = async (conversation: string, url: string | undefined, signal?: AbortSignal) => {
    const host = hostFor(conversation);

    if (!host) throw new PaneMissing(PANE_MISSING);

    return openPane(panes, host, conversation, url, signal);
  };

  return {
    connect: windows.connect,
    available: () => windows.newest() !== undefined,
    placed: (conversation: string) => placed.has(conversation),
    placement: (conversation: string): PaneHost | undefined => {
      const url = hostFor(conversation);
      const name = url && member(url)?.name;

      return url && name !== undefined ? { url, name } : undefined;
    },
    get: (conversation: string) => {
      const shown = shownPane(panes, conversation);
      const at = driven.get(conversation);

      return shown && { ...shown, ...(at !== undefined && { driven: at }) };
    },
    open,
    changeTab: (conversation: string, change: BrowserTabInput, signal: AbortSignal) =>
      changeTab(panes, conversation, change, signal),
    stop: async (conversation: string) => {
      driven.delete(conversation);
      await closePane(panes, conversation);
    },
    refresh: (signal: AbortSignal) =>
      (refreshing ??= refreshPanes(panes, signal).finally(() => {
        refreshing = undefined;
      })),
    forChat: (conversation: string, host: PaneHost): PaneRelay => ({
      host,
      run: async (operation, body, signal) => {
        driven.set(conversation, Date.now());

        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript can't see that a generic Omit plus the omitted key rebuilds PaneRequest<O>.
        const named = { ...body, conversation } as PaneRequest<typeof operation>;

        return request(panes, host.url, operation, named, signal);
      },
      open: async (url, signal) => {
        const screen = await open(conversation, url, signal);

        if (!screen) throw new Error(`The pane on ${host.name} didn't say which page it opened.`);

        return screen;
      },
    }),
  };
};

export type RelayedPanes = ReturnType<typeof createRelayedPanes>;

export type PageRequest<O extends PageOperation> = Omit<PaneRequest<O>, 'conversation'>;

export type PaneRelay = {
  host: PaneHost;
  run: <O extends PageOperation>(
    operation: O,
    body: PageRequest<NoInfer<O>>,
    signal?: AbortSignal,
  ) => Promise<PaneResponse<O>>;
  open: (url: string, signal?: AbortSignal) => Promise<string>;
};
