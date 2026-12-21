import { getLogger } from '@logtape/logtape';
import { desktopBrowserMarker } from '@visor/shared/browser/browser-marker';
import { DESKTOP_DEBUG_PORT } from '@visor/shared/build/desktop-runtime';
import type { BrowserFrameInput } from '@visor/shared/chats/conversation';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { fetchPageIcon } from '~/server/images/remote-image';

import {
  BrowserUnreachable,
  debuggerUrl,
  endpointUrl,
  navigateTo,
  openCdp,
  targetList,
} from './cdp';
import type { CdpConnect, CdpTargetHandle, CdpTransport } from './cdp';
import { deliverInFrame } from './frame-delivery';
import { pageOrigin, TooLate } from './frames';
import { BrowserRefusal } from './refusal';

const logger = getLogger(['visor', 'browser', 'desktop']);

export const DESKTOP_ENDPOINT = `http://127.0.0.1:${DESKTOP_DEBUG_PORT}`;

type Tab = { id: string; url: string; title: string; favicon?: string };

type DesktopBrowser = { id: string; url: string; tabs: Tab[]; active: string };

export type Target = {
  id: string;
  title: string;
  url: string;
  favicon?: string;
  debuggerUrl?: URL;
  connect?: CdpConnect;
};

type Admit = (target: Target, owner: string, signal: AbortSignal) => Promise<boolean>;

type Entry = { id: string; tabs: (Tab & { targetId?: string })[]; active: string };

const TAB_ID = /^[0-9a-f-]{36}(?:-[0-9a-f]{8})?$/;

type Registry = {
  origin: URL;
  transport?: CdpTransport;
  browsers: Map<string, Entry>;
  favicons: LRUCache<string, string>;
  admit?: Admit;
  admitted: Map<string, Set<string>>;
};

const MAX_FAVICONS = 500;

const isPage = (url: string) => /^https?:/.test(url);

const targetHandle = (target: Target): CdpTargetHandle => {
  if (target.connect) return target.connect;

  if (target.debuggerUrl) return target.debuggerUrl;

  throw new Error('Browser target has no debugger connection.');
};

const TargetSchema = z.object({
  type: z.literal('page'),
  id: z.string(),
  title: z.string(),
  url: z.string(),
  webSocketDebuggerUrl: z.string(),
  faviconUrl: z.catch(z.optional(z.string()), undefined),
});

const toTarget = (
  page: { id: string; title: string; url: string; faviconUrl?: string },
  connection: Pick<Target, 'connect' | 'debuggerUrl'>,
): Target => {
  const favicon = page.faviconUrl && isPage(page.faviconUrl) ? page.faviconUrl : undefined;

  return {
    id: page.id,
    title: page.title,
    url: page.url,
    ...(favicon ? { favicon } : {}),
    ...connection,
  };
};

const listTargets = async (
  { origin, transport }: Pick<Registry, 'origin' | 'transport'>,
  signal: AbortSignal,
): Promise<Target[]> => {
  if (transport) {
    return (await transport.listTargets(signal)).map((page) =>
      toTarget(page, { connect: page.connect }),
    );
  }

  const list = await targetList(origin, signal);

  return list.flatMap((value) => {
    const parsed = TargetSchema.safeParse(value);

    if (!parsed.success) return [];

    const page = parsed.data;

    return [
      toTarget(page, { debuggerUrl: debuggerUrl(page.webSocketDebuggerUrl, origin, page.id) }),
    ];
  });
};

export class PaneMissing extends BrowserRefusal {
  constructor(message: string, options?: ErrorOptions) {
    super(message, { code: 'pane-missing' }, options);
  }
}

const unknownTab = (message: string) => new BrowserRefusal(message, { code: 'not-found' });

const paneMissing = () =>
  new PaneMissing(
    "The browser pane didn't appear. Open this chat in the Visor window, or set a Chrome debugging address in Settings, Browser.",
  );

// A tab's history starts at its marked page, even in a view a closed tab left with its own.
// A build that refuses the reset still opens the tab, keeping the old back history.
const startHistory = async (target: Target, signal: AbortSignal) => {
  try {
    const cdp = await openCdp(targetHandle(target), signal);

    try {
      await cdp.send('Page.resetNavigationHistory');
    } finally {
      cdp.close();
    }
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Visor couldn't clear a reused browser view's history.", { error });
  }
};

const PANE_WAIT_MS = 15_000;

const findTarget = async (registry: Registry, tabId: string, signal: AbortSignal) => {
  const deadline = Date.now() + PANE_WAIT_MS;

  while (Date.now() < deadline) {
    const target = (
      await listTargets(registry, signal).catch((error: unknown) => {
        // Chrome can publish a newly opened target after its window appears.
        logger.debug('Listing desktop browser targets failed; retrying: {error}', { error });

        return [];
      })
    ).find((item) => item.title === desktopBrowserMarker(tabId));

    if (target) return target;

    await Bun.sleep(250);
    signal.throwIfAborted();
  }

  throw paneMissing();
};

// Admitted before its history is reset, so a target that is turned down is left as it was.
const ownTarget = async (registry: Registry, owner: string, tabId: string, signal: AbortSignal) => {
  const target = await findTarget(registry, tabId, signal);
  const admitted = registry.admitted.get(owner) ?? new Set<string>();

  if (registry.admit && !admitted.has(target.id)) {
    if (!(await registry.admit(target, owner, signal))) throw paneMissing();

    registry.admitted.set(owner, admitted.add(target.id));
  }

  await startHistory(target, signal);

  return target;
};

const shownTarget = async (
  registry: Registry,
  owner: string,
  entry: Entry,
  signal: AbortSignal,
) => {
  try {
    return await ownTarget(registry, owner, entry.active, signal);
  } catch (error) {
    if (registry.browsers.get(owner) === entry) registry.browsers.delete(owner);

    throw error;
  }
};

const logged = async <T>(step: string, pane: 'new' | 'reused', work: () => Promise<T>) => {
  const started = performance.now();

  try {
    return await work();
  } catch (error) {
    logger.warn(
      'Opening the browser pane: {step} failed after {ms} ms in a {pane} pane: {reason}',
      {
        step,
        ms: Math.round(performance.now() - started),
        pane,
        reason: error instanceof Error ? error.message : String(error),
      },
    );

    throw error;
  }
};

const navigate = async (
  target: Target,
  url: string,
  pane: 'new' | 'reused',
  signal: AbortSignal,
) => {
  const cdp = await logged('connecting to the pane', pane, () =>
    openCdp(targetHandle(target), signal),
  );

  try {
    await logged('navigating the browser pane', pane, () => navigateTo(cdp, url));
  } finally {
    cdp.close();
  }
};

const activeTab = (entry: Entry) => entry.tabs.find((tab) => tab.id === entry.active);

const openPane = async (
  registry: Registry,
  owner: string,
  url: string | undefined,
  signal: AbortSignal,
) => {
  const { browsers } = registry;

  // Visor Native starts Chromium with a chat's first pane, so nothing answers until that pane appears.
  const targets = await listTargets(registry, signal).catch((error: unknown) => {
    if (error instanceof BrowserUnreachable) return [];

    throw error;
  });

  const previous = browsers.get(owner);
  const previousTab = previous && activeTab(previous);
  const live = targets.find((target) => target.id === previousTab?.targetId);
  const id = crypto.randomUUID();

  const entry: Entry =
    previous && live ? previous : { id, tabs: [{ id, url: url ?? '', title: '' }], active: id };

  if (entry !== previous) browsers.set(owner, entry);

  const tabId = entry.active;
  const pane = live ? 'reused' : 'new';

  const target =
    live ??
    (await logged('finding the pane', pane, () => shownTarget(registry, owner, entry, signal)));

  // Read again: the owner may have opened, switched or closed tabs while the pane appeared.
  const current = browsers.get(owner);

  // Recorded before navigating, so a page that fails to load stays listed for the agent to retry,
  // and the window, seeing the tab has an address, leaves it off its start page.
  if (current) {
    browsers.set(owner, {
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, ...(url ? { url } : {}), targetId: target.id } : tab,
      ),
    });
  }

  if (url) await navigate(target, url, pane, signal);

  return target.id;
};

type TabAction = { action: 'add' | 'select' | 'close'; tab: string };

const changeTab = async (
  registry: Registry,
  owner: string,
  { action, tab }: TabAction,
  signal: AbortSignal,
) => {
  const entry = registry.browsers.get(owner);

  if (!entry || !TAB_ID.test(tab) || !tab.startsWith(entry.id)) {
    throw unknownTab('That tab is not part of this browser.');
  }

  const known = entry.tabs.some((item) => item.id === tab);

  if (action === 'close') {
    const index = entry.tabs.findIndex((item) => item.id === tab);

    if (index === -1) return;

    const tabs = entry.tabs.filter((item) => item.id !== tab);
    const neighbor = tabs[Math.min(index, tabs.length - 1)];

    if (!neighbor) registry.browsers.delete(owner);
    else {
      registry.browsers.set(owner, {
        ...entry,
        tabs,
        active: entry.active === tab ? neighbor.id : entry.active,
      });
    }

    return;
  }

  if (!known && action !== 'add') throw unknownTab('That tab is not part of this browser.');

  const target = known ? undefined : await ownTarget(registry, owner, tab, signal);
  // Read again: a refresh may have replaced the entry while the tab's page was found.
  const current = registry.browsers.get(owner);

  if (!current) throw unknownTab('This browser was closed.');

  registry.browsers.set(owner, {
    ...current,
    tabs: target
      ? [...current.tabs, { id: tab, url: '', title: '', targetId: target.id }]
      : current.tabs,
    active: tab,
  });
};

const targetOrigin = async (target: Target, signal: AbortSignal) => {
  const cdp = await openCdp(targetHandle(target), signal);

  try {
    return await pageOrigin(cdp.send);
  } finally {
    cdp.close();
  }
};

/**
 * How long a popup's message has, from listing Chrome's pages to the frame's answer. The pane gives
 * the whole trip 2.8 s from the message reaching it, under the 3 s Firebase's handler waits after
 * its acknowledgement, and cancels the request past that.
 */
const DELIVERY_MS = 2500;

class Stopped extends Error {}

const step = async <T>(name: string, deadline: AbortSignal, work: () => Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    const late = deadline.aborted || error instanceof TooLate;

    throw new Stopped(`${late ? 'timeout' : 'error'} while ${name}`, { cause: error });
  }
};

// Why a message got no reply, never the message itself, which carries auth tokens.
const stopped = (reason: string) => {
  logger.debug('A popup message got no reply: {reason}.', { reason });

  return undefined;
};

/**
 * Delivers a popup tab's message inside a frame of another tab's page, with the frame's reply. The
 * sender's origin is the one Chrome reports for the popup's page now, never what the page said, so
 * a sandboxed page's opaque origin never matches, and the frame must have that origin too. The pane
 * has already checked that the opener's page opened the popup; both must be tabs of this browser.
 */
const frameMessage = async (
  registry: Registry,
  owner: string,
  { popup, opener, frame, origin, data }: BrowserFrameInput,
  signal: AbortSignal,
) => {
  const tabs = registry.browsers.get(owner)?.tabs ?? [];
  const popupId = tabs.find((tab) => tab.id === popup)?.targetId;
  const openerId = tabs.find((tab) => tab.id === opener)?.targetId;

  if (!popupId || !openerId || popupId === openerId) return stopped('registry miss');

  const until = Date.now() + DELIVERY_MS;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(DELIVERY_MS)]);

  try {
    const targets = await step('listing pages', deadline, () => listTargets(registry, deadline));
    const sender = targets.find((target) => target.id === popupId);
    const page = targets.find((target) => target.id === openerId);

    if (!sender || !page) return stopped('no page target');

    const verified = await step("asking the popup's origin", deadline, () =>
      targetOrigin(sender, deadline),
    );

    if (verified !== origin || URL.parse(frame)?.origin !== verified) {
      return stopped('origin mismatch');
    }

    const delivery = await step('delivering in the frame', deadline, () =>
      deliverInFrame(targetHandle(page), frame, verified, data, { signal: deadline, until }),
    );

    if (!delivery.found) return stopped('no frame target');

    if (delivery.reply === undefined) return stopped('no reply');

    logger.debug('A popup message got a reply.');

    return delivery.reply;
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;

    signal.throwIfAborted();

    return stopped(error.message);
  }
};

const refreshPanes = async (registry: Registry, signal: AbortSignal) => {
  const { browsers, favicons } = registry;

  if (!browsers.size) return;

  const live = new Map(
    (await listTargets(registry, signal).catch(() => [])).map((target) => [target.id, target]),
  );

  for (const [owner, entry] of browsers) {
    const tabs = entry.tabs.map((tab) => {
      const target = tab.targetId === undefined ? undefined : live.get(tab.targetId);

      if (!target) return tab;

      // The start page lives at an internal address the owner never typed, under its marker title.
      const page = isPage(target.url);
      const favicon = page ? target.favicon : undefined;

      if (favicon) favicons.set(favicon, target.url);

      return {
        ...tab,
        url: page ? target.url : tab.url,
        title: page ? target.title : '',
        favicon,
      };
    });

    browsers.set(owner, { ...entry, tabs });
  }
};

const publicBrowser = (entry: Entry): DesktopBrowser => ({
  id: entry.id,
  url: activeTab(entry)?.url ?? '',
  tabs: entry.tabs.map(({ id, url, title, favicon }) => ({
    id,
    url,
    title,
    ...(favicon ? { favicon } : {}),
  })),
  active: entry.active,
});

const findLiveTarget = async (
  registry: Registry,
  owner: string,
  signal: AbortSignal,
  tab?: string,
) => {
  const entry = registry.browsers.get(owner);

  const chosen =
    entry && (tab === undefined ? activeTab(entry) : entry.tabs.find((item) => item.id === tab));

  const targetId = chosen?.targetId;
  const live = targetId ? await listTargets(registry, signal) : [];

  return live.find((target) => target.id === targetId);
};

const trackConnections = (readTransport?: () => CdpTransport | undefined) => {
  const entries: { transport?: CdpTransport }[] = [];

  return {
    current: () => readTransport?.() ?? entries.at(-1)?.transport,
    available: () => entries.length > 0,
    connect: (transport?: CdpTransport) => {
      let open = true;
      const entry = { transport };

      entries.push(entry);

      return () => {
        if (!open) return;

        open = false;

        const index = entries.lastIndexOf(entry);

        if (index !== -1) entries.splice(index, 1);
      };
    },
  };
};

const createRegistry = (
  origin: URL,
  currentTransport: () => CdpTransport | undefined,
  admit?: Admit,
): Registry => ({
  origin,
  get transport() {
    return currentTransport();
  },
  browsers: new Map(),
  favicons: new LRUCache({ max: MAX_FAVICONS }),
  admitted: new Map(),
  ...(admit ? { admit } : {}),
});

const browserPages = (browsers: ReadonlyMap<string, Entry>, owner: string) => {
  const entry = browsers.get(owner);

  const tabs = (entry?.tabs ?? []).toSorted(
    (one, two) => Number(one.id === entry?.active) - Number(two.id === entry?.active),
  );

  return new Set(tabs.flatMap((tab) => (tab.targetId ? [tab.targetId] : [])));
};

type DesktopOptions = { admit?: Admit; readTransport?: () => CdpTransport | undefined };

export const createDesktopBrowsers = (
  endpoint = DESKTOP_ENDPOINT,
  { admit, readTransport }: DesktopOptions = {},
) => {
  const defaultOrigin = endpointUrl(endpoint);
  const connections = trackConnections(readTransport);
  const registry = createRegistry(defaultOrigin, connections.current, admit);
  const { browsers } = registry;

  return {
    get endpoint() {
      return defaultOrigin.origin;
    },
    get transport() {
      return connections.current();
    },
    guarded: (gate: Admit) =>
      createDesktopBrowsers(endpoint, { admit: gate, readTransport: connections.current }),
    connect: connections.connect,
    available: connections.available,
    get: (owner: string): DesktopBrowser | undefined => {
      const entry = browsers.get(owner);

      return entry && publicBrowser(entry);
    },
    pages: (owner: string) => browserPages(browsers, owner),
    open: (owner: string, url: string | undefined, signal: AbortSignal) =>
      openPane(registry, owner, url, signal),
    changeTab: (owner: string, change: TabAction, signal: AbortSignal) =>
      changeTab(registry, owner, change, signal),
    refresh: (signal: AbortSignal) => refreshPanes(registry, signal),
    frameMessage: (owner: string, input: BrowserFrameInput, signal: AbortSignal) =>
      frameMessage(registry, owner, input, signal),
    favicon: async (url: string, signal: AbortSignal) => {
      const page = registry.favicons.get(url);

      return page ? fetchPageIcon(url, page, signal) : undefined;
    },
    target: async (owner: string, signal: AbortSignal, tab?: string) => {
      const found = await findLiveTarget(registry, owner, signal, tab);

      return found ? targetHandle(found) : undefined;
    },
    debuggerUrl: async (owner: string, signal: AbortSignal, tab?: string) =>
      (await findLiveTarget(registry, owner, signal, tab))?.debuggerUrl,
    stop: (owner: string) => {
      browsers.delete(owner);
      registry.admitted.delete(owner);
    },
  };
};

export type DesktopBrowsers = ReturnType<typeof createDesktopBrowsers>;
