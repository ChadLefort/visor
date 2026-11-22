import { getLogger } from '@logtape/logtape';
import type { PaneRefusal } from '@visor/shared/browser-pane-refusal';
import {
  PANE_OPERATIONS,
  type PaneOperation,
  type PaneResponse,
} from '@visor/shared/browser-pane-relay';
import type { SettingsValues } from '@visor/shared/settings';
import { LRUCache } from 'lru-cache';
import type * as z from 'zod/mini';

import { bearerKey, hashKey } from '@/server/auth/key-hash';
import { ResponseTooLarge } from '@/server/browser/cdp';
import { createDesktopBrowsers, PaneMissing, UnknownTab } from '@/server/browser/desktop';
import {
  AddressRefused,
  type PageMemory,
  PageNotFound,
  Refused,
  type Scope,
  StaleNode,
  webUrl,
} from '@/server/browser/page';
import type { LinkService } from '@/server/link/service';

import { createPaneChecks } from './check';
import {
  clickScreen,
  listPages,
  navigateScreen,
  ReplyTooLarge,
  screenshotScreen,
  snapshotScreen,
  typeScreen,
} from './page-operations';
import { linkedPartition } from './partition';

const logger = getLogger(['visor', 'browser', 'relay']);

type PaneInput<O extends PaneOperation> = z.output<(typeof PANE_OPERATIONS)[O]['request']>;

export type PaneAnswer<O extends PaneOperation> =
  { reply: PaneResponse<O> } | { refusal: PaneRefusal };

/** Each operation, answering nothing for a caller that isn't a linked instance. */
export type PaneHandlers = {
  [O in PaneOperation]: (
    headers: Headers,
    input: PaneInput<O>,
    signal: AbortSignal,
  ) => Promise<PaneAnswer<O> | undefined>;
};

type Options = {
  /** This computer's CEF, where the window's panes are. */
  endpoint: string;
  /** This backend's own origin, which the desktop host watches for check addresses. */
  origin: string;
  readSettings: () => Promise<Pick<SettingsValues, 'linkedBrowserPane'>>;
  link: Pick<LinkService, 'caller' | 'view'>;
  checkWaitMs?: number;
};

type Caller = { url: string; keyHash: string };

type Owner = Caller & { key: string; conversation: string };

const RELAYED = { relayed: true } as const;

const refusalOf = (error: unknown): PaneRefusal => {
  if (error instanceof PaneMissing) return { code: 'pane-missing' };

  if (error instanceof PageNotFound || error instanceof UnknownTab) return { code: 'not-found' };

  if (error instanceof Refused && error.reason) return { code: 'refused', reason: error.reason };

  if (error instanceof AddressRefused) return { code: 'refused', reason: 'address' };

  if (error instanceof StaleNode) return { code: 'refused', reason: 'stale' };

  if (error instanceof ResponseTooLarge || error instanceof ReplyTooLarge)
    return { code: 'refused', reason: 'too-large' };

  return { code: 'failed' };
};

const tooLarge = (operation: PaneOperation, reply: object) => {
  if (Buffer.byteLength(JSON.stringify(reply)) > PANE_OPERATIONS[operation].responseLimit)
    throw new ReplyTooLarge();
};

// A tab that moved to this computer's own pages keeps its address and title here.
const onTheWeb = (url: string) => {
  try {
    webUrl(url, RELAYED);

    return true;
  } catch {
    return false;
  }
};

const partitionOf = (owner: Owner) =>
  linkedPartition(new URL(owner.url).origin, owner.conversation);

// Keyed by the caller's own key, so nothing a request names reaches another member's panes.
const ownerOf = (caller: Caller, conversation: string): Owner => ({
  ...caller,
  key: `${caller.keyHash}:${conversation}`,
  conversation,
});

const createPanes = (endpoint: string, checks: ReturnType<typeof createPaneChecks>) => {
  // Only owners that opened a pane, which admit checks targets against.
  const owners = new Map<string, Owner>();

  const registry = createDesktopBrowsers(endpoint, {
    admit: async (target, key, signal) => {
      const owner = owners.get(key);

      return owner !== undefined && checks.admit(target, partitionOf(owner), signal);
    },
  });

  return {
    endpoint,
    owners,
    registry,
    memories: new LRUCache<string, PageMemory>({ max: 64 }),
    // One counter for every pane, so a number from one never names an element in another.
    counter: { next: 1 },
  };
};

type Panes = ReturnType<typeof createPanes>;

const forget = ({ registry, owners, memories }: Panes, key: string) => {
  registry.stop(key);
  owners.delete(key);
  memories.delete(key);
};

const opening = (panes: Panes, caller: Caller, conversation: string) => {
  const owner = ownerOf(caller, conversation);

  panes.owners.set(owner.key, owner);

  return owner;
};

const scopeOf = ({ endpoint, registry, memories, counter }: Panes, { key }: Owner): Scope => {
  const memory = memories.get(key) ?? {
    observations: new LRUCache({ max: 16 }),
    numbering: new LRUCache({ max: 16 }),
  };

  memories.set(key, memory);

  return {
    ...memory,
    config: {
      chromeEndpoint: endpoint,
      ...RELAYED,
      owned: {
        list: async () => registry.pages(key),
        open: (url, signal) =>
          registry.open(key, url, signal ?? AbortSignal.timeout(PANE_OPERATIONS.open.deadlineMs)),
      },
    },
    privateValues: new Set(),
    counter,
    shown: new Map(),
    rules: [],
  };
};

const browserOf = ({ registry }: Panes, owner: Owner) => {
  const browser = registry.get(owner.key);

  return (
    browser && {
      id: browser.id,
      url: browser.url,
      tabs: browser.tabs.map(({ id, url, title }) =>
        onTheWeb(url) ? { id, url, title } : { id, url: '', title: '' },
      ),
      active: browser.active,
      partition: partitionOf(owner),
    }
  );
};

type Answer = <O extends PaneOperation>(
  operation: O,
  headers: Headers,
  signal: AbortSignal,
  work: (caller: Caller, signal: AbortSignal) => Promise<PaneResponse<O>>,
) => Promise<PaneAnswer<O> | undefined>;

// Each operation's gate: a member that left loses its panes, then the caller must be a member
// and the setting on.
const answerFor =
  ({ link, readSettings }: Pick<Options, 'link' | 'readSettings'>, panes: Panes): Answer =>
  async (operation, headers, signal, work) => {
    const view = link.view();
    const members = new Set(view.linked ? view.members.map((member) => member.url) : []);

    for (const [key, owner] of panes.owners) if (!members.has(owner.url)) forget(panes, key);

    const member = link.caller(headers);
    const key = bearerKey(headers.get('authorization'));

    if (!member || !key) return undefined;

    if ((await readSettings()).linkedBrowserPane !== true) return { refusal: { code: 'off' } };

    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(PANE_OPERATIONS[operation].deadlineMs),
    ]);

    try {
      const reply = await work({ url: member.url, keyHash: hashKey(key) }, deadline);

      tooLarge(operation, reply);

      return { reply };
    } catch (error) {
      const refusal = refusalOf(error);

      // The code and the error's kind alone: a page's address or text never reaches the log.
      logger.info('A linked pane {operation} was turned down: {code} ({kind})', {
        operation,
        code: refusal.code,
        kind: error instanceof Error ? error.constructor.name : typeof error,
      });

      return { refusal };
    }
  };

type BrowserOperation = 'open' | 'state' | 'tab' | 'close';

const browserOperations = (panes: Panes, answer: Answer): Pick<PaneHandlers, BrowserOperation> => ({
  open: (headers, { conversation, url }, signal) =>
    answer('open', headers, signal, async (caller, deadline) => {
      const href = url === undefined ? undefined : webUrl(url, RELAYED).href;
      const owner = opening(panes, caller, conversation);

      const screen = await panes.registry
        .open(owner.key, href, deadline)
        .catch((error: unknown) => {
          // A pane that never appeared leaves no browser, and so no owner to check targets for.
          if (!panes.registry.get(owner.key)) panes.owners.delete(owner.key);

          throw error;
        });

      const browser = browserOf(panes, owner);

      if (!browser) throw new UnknownTab('This browser was closed.');

      return { browser, screen };
    }),
  state: (headers, { conversations }, signal) =>
    answer('state', headers, signal, async (caller, deadline) => {
      await panes.registry.refresh(deadline);

      return {
        browsers: Object.fromEntries(
          conversations.flatMap((conversation) => {
            const browser = browserOf(panes, ownerOf(caller, conversation));

            return browser ? [[conversation, browser]] : [];
          }),
        ),
      };
    }),
  tab: (headers, { conversation, action, tab }, signal) =>
    answer('tab', headers, signal, async (caller, deadline) => {
      // A browser to change exists only once open made its owner.
      const owner = ownerOf(caller, conversation);

      await panes.registry.changeTab(owner.key, { action, tab }, deadline);

      return { browser: browserOf(panes, owner) ?? null };
    }),
  close: (headers, { conversation }, signal) =>
    answer('close', headers, signal, async (caller) => {
      forget(panes, ownerOf(caller, conversation).key);

      return {};
    }),
});

const pageOperations = (panes: Panes, answer: Answer): Omit<PaneHandlers, BrowserOperation> => {
  const scope = (caller: Caller, conversation: string) =>
    scopeOf(panes, ownerOf(caller, conversation));

  return {
    list: (headers, { conversation }, signal) =>
      answer('list', headers, signal, (caller, deadline) =>
        listPages(scope(caller, conversation), deadline),
      ),
    navigate: (headers, { conversation, screen, url }, signal) =>
      answer('navigate', headers, signal, (caller, deadline) =>
        navigateScreen(scope(caller, conversation), screen, url, deadline),
      ),
    snapshot: (headers, { conversation, screen, ...options }, signal) =>
      answer('snapshot', headers, signal, (caller, deadline) =>
        snapshotScreen(scope(caller, conversation), screen, options, deadline),
      ),
    screenshot: (headers, { conversation, screen }, signal) =>
      answer('screenshot', headers, signal, (caller, deadline) =>
        screenshotScreen(scope(caller, conversation), screen, deadline),
      ),
    click: (headers, { conversation, screen, node }, signal) =>
      answer('click', headers, signal, (caller, deadline) =>
        clickScreen(scope(caller, conversation), screen, node, deadline),
      ),
    type: (headers, { conversation, screen, node, text }, signal) =>
      answer('type', headers, signal, (caller, deadline) =>
        typeScreen(scope(caller, conversation), screen, node, text, deadline),
      ),
  };
};

/**
 * This computer's browser pane, for linked instances' chats shown in its window. Each member's
 * chats get panes of their own, which it reaches only once the desktop host says a target is a view
 * made in that chat's partition.
 */
export const createPaneHost = (options: Options) => {
  const checks = createPaneChecks({
    origin: options.origin,
    ...(options.checkWaitMs ? { waitMs: options.checkWaitMs } : {}),
  });

  const panes = createPanes(options.endpoint, checks);
  const answer = answerFor(options, panes);

  return {
    ...browserOperations(panes, answer),
    ...pageOperations(panes, answer),
    seen: checks.seen,
  };
};
