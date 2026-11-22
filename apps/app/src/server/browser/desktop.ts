import { getLogger } from '@logtape/logtape';
import type { BrowserFrameInput } from '@visor/shared/conversation';
import { LRUCache } from 'lru-cache';

import { fetchImage } from '@/server/images/remote-image';

import { connect, debuggerUrl, endpointUrl, metadata, NavigationFailed, record } from './cdp';
import { deliverInFrame, pageOrigin, TooLate } from './frames';
import { BrowserRefusal } from './refusal';

const logger = getLogger(['visor', 'browser', 'desktop']);

export const DESKTOP_ENDPOINT = 'http://127.0.0.1:9433';

/** One page of a conversation's browser; the first tab's id is the browser's own. */
type Tab = { id: string; url: string; title: string; favicon?: string };

type DesktopBrowser = { id: string; url: string; tabs: Tab[]; active: string };

export type Target = { id: string; title: string; url: string; favicon?: string; debuggerUrl: URL };

type Admit = (target: Target, owner: string, signal: AbortSignal) => Promise<boolean>;

type Entry = { id: string; tabs: (Tab & { targetId?: string })[]; active: string };

// The desktop window renders a page titled with this marker, so the backend can find its CDP target.
export const desktopBrowserMarker = (id: string) => `visor:${id}`;

/** A tab the app opens beside the first: the browser's id and a short suffix of its own. */
const TAB_ID = /^[0-9a-f-]{36}(?:-[0-9a-f]{8})?$/;

/** Favicon addresses the browser reported, which are the only ones the backend fetches. */
type Registry = {
  origin: URL;
  browsers: Map<string, Entry>;
  favicons: LRUCache<string, true>;
  admit?: Admit;
  /** The targets each owner's admit took, which a view keeps since it never changes partition. */
  admitted: Map<string, Set<string>>;
};

const MAX_FAVICONS = 500;

const isPage = (url: string) => /^https?:/.test(url);

const listTargets = async (origin: URL, signal: AbortSignal): Promise<Target[]> => {
  const data = await metadata(origin, signal);

  if (!Array.isArray(data)) throw new Error('Invalid desktop browser page list.');

  return data.flatMap((value) => {
    const page = record(value);

    if (
      page.type !== 'page' ||
      typeof page.id !== 'string' ||
      typeof page.title !== 'string' ||
      typeof page.url !== 'string' ||
      typeof page.webSocketDebuggerUrl !== 'string'
    )
      return [];

    const favicon =
      typeof page.faviconUrl === 'string' && isPage(page.faviconUrl) ? page.faviconUrl : undefined;

    return [
      {
        id: page.id,
        title: page.title,
        url: page.url,
        ...(favicon ? { favicon } : {}),
        debuggerUrl: debuggerUrl(page.webSocketDebuggerUrl, origin, page.id),
      },
    ];
  });
};

/** The window never rendered the pane, as when the chat isn't open in it. */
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
    const cdp = await connect(target.debuggerUrl, signal);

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

// Waits for the desktop window to render the tab's marked page.
const findTarget = async ({ origin }: Registry, tabId: string, signal: AbortSignal) => {
  const deadline = Date.now() + 15_000;

  while (Date.now() < deadline) {
    const target = (
      await listTargets(origin, signal).catch((error: unknown) => {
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

// A pane that never appeared leaves no entry, so the next open asks for a fresh one.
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

// Which step of opening a pane failed, how long it took and why, never the address.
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
    connect(target.debuggerUrl, signal),
  );

  try {
    await logged('navigating the browser pane', pane, async () => {
      const result = record(await cdp.send('Page.navigate', { url }));

      if (result.errorText) throw new NavigationFailed(result.errorText);
    });
  } finally {
    cdp.close();
  }
};

const activeTab = (entry: Entry) => entry.tabs.find((tab) => tab.id === entry.active);

// Shows the item's browser pane if needed, then navigates its open tab to the URL when given.
const openPane = async (
  registry: Registry,
  owner: string,
  url: string | undefined,
  signal: AbortSignal,
) => {
  const { browsers } = registry;
  const targets = await listTargets(registry.origin, signal);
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
  if (current)
    browsers.set(owner, {
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, ...(url ? { url } : {}), targetId: target.id } : tab,
      ),
    });

  if (url) await navigate(target, url, pane, signal);

  return target.id;
};

type TabAction = { action: 'add' | 'select' | 'close'; tab: string };

// The app opens, switches and closes tabs; the backend follows so tools and picks use the open one.
const changeTab = async (
  registry: Registry,
  owner: string,
  { action, tab }: TabAction,
  signal: AbortSignal,
) => {
  const entry = registry.browsers.get(owner);

  if (!entry || !TAB_ID.test(tab) || !tab.startsWith(entry.id))
    throw unknownTab('That tab is not part of this browser.');

  const known = entry.tabs.some((item) => item.id === tab);

  if (action === 'close') {
    const index = entry.tabs.findIndex((item) => item.id === tab);

    // A tab still being added isn't here yet; closing it leaves the rest alone.
    if (index === -1) return;

    const tabs = entry.tabs.filter((item) => item.id !== tab);
    const neighbor = tabs[Math.min(index, tabs.length - 1)];

    if (!neighbor) registry.browsers.delete(owner);
    else
      registry.browsers.set(owner, {
        ...entry,
        tabs,
        active: entry.active === tab ? neighbor.id : entry.active,
      });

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

// The real origin of the page a target shows now, asked of the page itself.
const targetOrigin = async (target: Target, signal: AbortSignal) => {
  const cdp = await connect(target.debuggerUrl, signal);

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

/** A step of a delivery that failed or ran out of time, named for the debug log. */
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
  { origin: endpoint, browsers }: Registry,
  owner: string,
  { popup, opener, frame, origin, data }: BrowserFrameInput,
  signal: AbortSignal,
) => {
  const tabs = browsers.get(owner)?.tabs ?? [];
  const popupId = tabs.find((tab) => tab.id === popup)?.targetId;
  const openerId = tabs.find((tab) => tab.id === opener)?.targetId;

  if (!popupId || !openerId || popupId === openerId) return stopped('registry miss');

  const until = Date.now() + DELIVERY_MS;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(DELIVERY_MS)]);

  try {
    const targets = await step('listing pages', deadline, () => listTargets(endpoint, deadline));
    const sender = targets.find((target) => target.id === popupId);
    const page = targets.find((target) => target.id === openerId);

    if (!sender || !page) return stopped('no page target');

    const verified = await step("asking the popup's origin", deadline, () =>
      targetOrigin(sender, deadline),
    );

    if (verified !== origin || URL.parse(frame)?.origin !== verified)
      return stopped('origin mismatch');

    const delivery = await step('delivering in the frame', deadline, () =>
      deliverInFrame(page.debuggerUrl, frame, verified, data, { signal: deadline, until }),
    );

    if (!delivery.found) return stopped('no frame target');

    if (delivery.reply === undefined) return stopped('no reply');

    logger.debug('A popup message got a reply.');

    return delivery.reply;
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;

    // The pane gave up on the request, so nothing waits for an answer.
    signal.throwIfAborted();

    return stopped(error.message);
  }
};

// Picks up navigation and titles the owner or page made since the last read.
const refreshPanes = async ({ origin, browsers, favicons }: Registry, signal: AbortSignal) => {
  if (!browsers.size) return;

  const live = new Map(
    (
      await listTargets(origin, signal).catch(
        () => /* An unavailable Chrome endpoint has no live panes to advertise. */ [],
      )
    ).map((target) => [target.id, target]),
  );

  for (const [owner, entry] of browsers) {
    const tabs = entry.tabs.map((tab) => {
      const target = tab.targetId === undefined ? undefined : live.get(tab.targetId);

      if (!target) return tab;

      // The start page lives at an internal address the owner never typed, under its marker title.
      const page = isPage(target.url);
      const favicon = page ? target.favicon : undefined;

      if (favicon) favicons.set(favicon, true);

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

export const createDesktopBrowsers = (
  endpoint = DESKTOP_ENDPOINT,
  { admit }: { admit?: Admit } = {},
) => {
  const registry: Registry = {
    origin: endpointUrl(endpoint),
    browsers: new Map(),
    favicons: new LRUCache({ max: MAX_FAVICONS }),
    admitted: new Map(),
    ...(admit ? { admit } : {}),
  };

  const { browsers } = registry;
  let windows = 0;

  return {
    endpoint,
    // Called while a desktop window holds a live dashboard stream; returns the release.
    connect: () => {
      let open = true;

      windows += 1;

      return () => {
        if (open) windows -= 1;

        open = false;
      };
    },
    available: () => windows > 0,
    get: (owner: string): DesktopBrowser | undefined => {
      const entry = browsers.get(owner);

      return entry && publicBrowser(entry);
    },
    /** Every tab's page, so the agent can read and use any of them. */
    pages: (owner: string) =>
      new Set(
        (browsers.get(owner)?.tabs ?? []).flatMap((tab) => (tab.targetId ? [tab.targetId] : [])),
      ),
    open: (owner: string, url: string | undefined, signal: AbortSignal) =>
      openPane(registry, owner, url, signal),
    changeTab: (owner: string, change: TabAction, signal: AbortSignal) =>
      changeTab(registry, owner, change, signal),
    refresh: (signal: AbortSignal) => refreshPanes(registry, signal),
    frameMessage: (owner: string, input: BrowserFrameInput, signal: AbortSignal) =>
      frameMessage(registry, owner, input, signal),
    /** A tab's icon, for an address the browser reported as one. */
    favicon: async (url: string, signal: AbortSignal) =>
      registry.favicons.has(url) ? fetchImage(url, signal) : undefined,
    /** Where to reach the item's open tab over CDP, while it's open. */
    debuggerUrl: async (owner: string, signal: AbortSignal) => {
      const entry = browsers.get(owner);
      const targetId = entry && activeTab(entry)?.targetId;
      const live = targetId ? await listTargets(registry.origin, signal) : [];

      return live.find((target) => target.id === targetId)?.debuggerUrl;
    },
    stop: (owner: string) => {
      browsers.delete(owner);
      registry.admitted.delete(owner);
    },
  };
};

export type DesktopBrowsers = ReturnType<typeof createDesktopBrowsers>;
