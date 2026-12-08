import { getLogger } from '@logtape/logtape';
import { PANE_CHECK_WAIT_MS } from '@visor/shared/browser/browser-pane-check';
import type { PaneRefusal } from '@visor/shared/browser/browser-pane-refusal';
import { PANE_OPERATIONS } from '@visor/shared/browser/browser-pane-relay';
import type { PaneOperation, PaneResponse } from '@visor/shared/browser/browser-pane-relay';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { LRUCache } from 'lru-cache';
import type * as z from 'zod/mini';

import { ResponseTooLarge } from '~/server/browser/cdp';
import type { DesktopBrowsers } from '~/server/browser/desktop';
import { resolveHost } from '~/server/browser/local-address';
import type { ResolveHost } from '~/server/browser/local-address';
import { newPageMemory, offThisComputer, webUrl } from '~/server/browser/page';
import type { PageMemory, Scope } from '~/server/browser/page';
import { BrowserRefusal, replyTooLarge } from '~/server/browser/refusal';
import type { LinkService } from '~/server/link/service';

import { createPaneChecks } from './check';
import {
  clickScreen,
  listPages,
  navigateScreen,
  screenshotScreen,
  snapshotScreen,
  typeScreen,
} from './page-operations';
import { linkedPartition } from './partition';

const logger = getLogger(['visor', 'browser', 'relay']);

type PaneInput<O extends PaneOperation> = z.output<(typeof PANE_OPERATIONS)[O]['request']>;

type PaneAnswer<O extends PaneOperation> = { reply: PaneResponse<O> } | { refusal: PaneRefusal };

type Options = {
  desktop: Pick<DesktopBrowsers, 'guarded'>;
  origin: string;
  readSettings: () => Promise<Pick<SettingsValues, 'linkedBrowserPane'>>;
  link: Pick<LinkService, 'view'>;
  checkWaitMs?: number;
  resolve?: ResolveHost;
};

type Caller = { url: string; signer: string };

type Owner = Caller & { key: string; conversation: string };

const refusalOf = (error: unknown): PaneRefusal => {
  if (error instanceof BrowserRefusal) return error.refusal;

  if (error instanceof ResponseTooLarge) return { code: 'refused', reason: 'too-large' };

  return { code: 'failed' };
};

const tooLarge = (operation: PaneOperation, reply: object) => {
  if (Buffer.byteLength(JSON.stringify(reply)) > PANE_OPERATIONS[operation].responseLimit) {
    throw replyTooLarge();
  }
};

const partitionOf = (owner: Owner) =>
  linkedPartition(new URL(owner.url).origin, owner.conversation);

// Keyed by the caller's own key, so nothing a request names reaches another member's panes.
const ownerOf = (caller: Caller, conversation: string): Owner => ({
  ...caller,
  key: `${caller.signer}:${conversation}`,
  conversation,
});

const createPanes = (
  desktop: Options['desktop'],
  checks: ReturnType<typeof createPaneChecks>,
  resolve: ResolveHost,
) => {
  const owners = new Map<string, Owner>();

  const registry = desktop.guarded(async (target, key, signal) => {
    const owner = owners.get(key);

    return owner !== undefined && checks.admit(target, partitionOf(owner), signal);
  });

  return {
    endpoint: registry.endpoint,
    owners,
    registry,
    relayed: { relayed: true, resolve } as const,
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

const scopeOf = (
  { endpoint, registry, memories, counter, relayed }: Panes,
  { key }: Owner,
): Scope => {
  const memory = memories.get(key) ?? newPageMemory();

  memories.set(key, memory);

  return {
    ...memory,
    config: {
      chromeEndpoint: endpoint,
      ...relayed,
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

const browserOf = async ({ registry, relayed }: Panes, owner: Owner) => {
  const browser = registry.get(owner.key);

  return (
    browser && {
      id: browser.id,
      url: browser.url,
      tabs: await Promise.all(
        browser.tabs.map(async ({ id, url, title }) =>
          (await offThisComputer(url, relayed.resolve))
            ? { id, url, title }
            : { id, url: '', title: '' },
        ),
      ),
      active: browser.active,
      partition: partitionOf(owner),
    }
  );
};

type Work<O extends PaneOperation> = (
  panes: Panes,
  caller: Caller,
  input: PaneInput<O>,
  signal: AbortSignal,
) => Promise<PaneResponse<O>>;

const onPage =
  <I extends { conversation: string }, R>(
    run: (scope: Scope, input: I, signal: AbortSignal) => Promise<R>,
  ) =>
  (panes: Panes, caller: Caller, input: I, signal: AbortSignal) =>
    run(scopeOf(panes, ownerOf(caller, input.conversation)), input, signal);

const WORK: { [O in PaneOperation]: Work<O> } = {
  open: async (panes, caller, { conversation, url }, signal) => {
    const href = url === undefined ? undefined : (await webUrl(url, panes.relayed)).href;
    const owner = ownerOf(caller, conversation);

    panes.owners.set(owner.key, owner);

    const screen = await panes.registry.open(owner.key, href, signal).catch((error: unknown) => {
      // A pane that never appeared leaves no browser, and so no owner to check targets for.
      if (!panes.registry.get(owner.key)) panes.owners.delete(owner.key);

      throw error;
    });

    const browser = await browserOf(panes, owner);

    if (!browser) throw new BrowserRefusal('This browser was closed.', { code: 'not-found' });

    return { browser, screen };
  },
  state: async (panes, caller, { conversations }, signal) => {
    await panes.registry.refresh(signal);

    return {
      browsers: Object.fromEntries(
        (
          await Promise.all(
            conversations.map(async (conversation) => {
              const browser = await browserOf(panes, ownerOf(caller, conversation));

              return browser ? [[conversation, browser] as const] : [];
            }),
          )
        ).flat(),
      ),
    };
  },
  tab: async (panes, caller, { conversation, action, tab }, signal) => {
    const owner = ownerOf(caller, conversation);

    await panes.registry.changeTab(owner.key, { action, tab }, signal);

    return { browser: (await browserOf(panes, owner)) ?? null };
  },
  close: async (panes, caller, { conversation }) => {
    forget(panes, ownerOf(caller, conversation).key);

    return {};
  },
  list: onPage(listPages),
  navigate: onPage(navigateScreen),
  snapshot: onPage(snapshotScreen),
  screenshot: onPage(screenshotScreen),
  click: onPage(clickScreen),
  type: onPage(typeScreen),
};

// A member that left loses its panes on the next call, since the link has no hook to say so.
const sweep = (link: Options['link'], panes: Panes) => {
  const view = link.view();
  const members = new Set(view.linked ? view.members.map((member) => member.url) : []);

  for (const [key, owner] of panes.owners) if (!members.has(owner.url)) forget(panes, key);
};

const turnedDown = (operation: PaneOperation, error: unknown) => {
  const refusal = refusalOf(error);

  // The code and the reason or error's kind alone: a page's address or text never reaches the log.
  logger.info('A linked pane {operation} was turned down: {code} ({why})', {
    operation,
    code: refusal.code,
    why:
      refusal.code === 'refused'
        ? refusal.reason
        : error instanceof Error
          ? error.constructor.name
          : typeof error,
  });

  return refusal;
};

export const createLentPanes = ({
  checkWaitMs = PANE_CHECK_WAIT_MS,
  resolve = resolveHost,
  ...options
}: Options) => {
  const checks = createPaneChecks({ origin: options.origin, waitMs: checkWaitMs });
  const panes = createPanes(options.desktop, checks, resolve);
  const lends = async () => (await options.readSettings()).linkedBrowserPane === true;

  return {
    serve: async <O extends PaneOperation>(
      operation: O,
      caller: Caller,
      input: PaneInput<O>,
      signal: AbortSignal,
    ): Promise<PaneAnswer<O>> => {
      sweep(options.link, panes);

      if (!(await lends())) return { refusal: { code: 'off' } };

      const deadline = AbortSignal.any([
        signal,
        AbortSignal.timeout(PANE_OPERATIONS[operation].deadlineMs),
      ]);

      try {
        const reply = await WORK[operation](panes, caller, input, deadline);

        tooLarge(operation, reply);

        return { reply };
      } catch (error) {
        return { refusal: turnedDown(operation, error) };
      }
    },
    address: async () => {
      if (!(await lends())) return undefined;

      const view = options.link.view();

      return view.linked ? view.self : undefined;
    },
    seen: checks.seen,
  };
};

export type LentPanes = ReturnType<typeof createLentPanes>;
