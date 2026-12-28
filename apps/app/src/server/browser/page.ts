import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { str } from '@earendil-works/pi-schema';
import { getLogger } from '@logtape/logtape';
import { shownText } from '@visor/shared/shown-text';
import { parseOrThrow } from '@visor/shared/wire';
import escapeStringRegexp from 'escape-string-regexp';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { PANE_NODE_CHARS } from '~/server/browser/relay/pane-relay';
import { parseScreen } from '~/server/devices/screens';
import type { Confinement } from '~/server/files/confinement';
import type { ShownSize } from '~/server/images/screenshot';
import type { Config } from '~/server/runtime/config';
import { conversationEnvironment } from '~/server/sandbox/tools';
import type { Vault } from '~/server/vault/bitwarden';

import { isAwake, keepAwake } from './awake';
import {
  captureScreenshot,
  CommandFailed,
  CommandTimedOut,
  debuggerUrl,
  endpointUrl,
  evaluate,
  frameTree,
  isolatedWorld,
  navigateTo,
  NavigationFailed,
  openCdp,
  parseReply,
  resolveNode,
  ResponseTooLarge,
  targetList,
} from './cdp';
import type { Cdp, CdpTargetHandle, CdpTransport } from './cdp';
import { agreesToLeave, answerDialogs } from './dialogs';
import { matching, noneMatch, notASelector, readWanted, severalMatch } from './elements';
import type { Wanted } from './elements';
import { isThisComputer, reachedHosts } from './local-address';
import type { ResolveHost } from './local-address';
import { changesIn, folded, linesWith, outline, wholeText } from './outline';
import { BrowserRefusal, refused } from './refusal';
import { KEEP_WATCHING, loadedBefore, readable, watchLoading } from './settle';
import type { Acted, Loading } from './settle';
import { AxNodeSchema, formatTree } from './snapshot';
import type { AxNode, Numbering } from './snapshot';

export type OwnedPages = {
  list: () => Promise<Set<string>>;
  open: (url: string, signal?: AbortSignal) => Promise<{ page: string; chrome?: BrowserConfig }>;
  adopt?: () => Promise<void>;
};

export type BrowserConfig = Pick<Config, 'chromeEndpoint'> & {
  transport?: CdpTransport;
  workspace?: string;
  // oxlint-disable-next-line visor/comments -- Chrome runs on the host and reads its files
  // A sandboxed conversation's browser stays on the web, since Chrome reads files outside its VM.
  sandboxed?: boolean;
  owned?: OwnedPages;
  relayed?: true;
  resolve?: ResolveHost;
  vault?: Vault;
};

type Page = { id: string; url: string; target: CdpTargetHandle };

type TooLongPage = { id: string; url: undefined };

export type PageFrame = { id: string; loaderId: string; url: string };

export type PageMemory = {
  numbering: LRUCache<string, Numbering>;
  acted: LRUCache<string, Acted>;
};

export const newPageMemory = (): PageMemory => ({
  numbering: new LRUCache({ max: 16 }),
  acted: new LRUCache({ max: 16 }),
});

export type ScopeState = PageMemory & {
  shown: Map<string, ShownSize>;
  privateValues: Set<string>;
  counter: Numbering['counter'];
  patienceMs: number;
};

export const PATIENCE_MS = 10_000;

// Big documentation and app pages send several megabytes of accessibility tree.
const SNAPSHOT_BYTES = 32_000_000;
export const WAITING_BYTES = SNAPSHOT_BYTES * 4;

export const snapshotBytes = (waitFor: string | undefined) =>
  waitFor ? WAITING_BYTES : SNAPSHOT_BYTES;

const MAX_AX_NODES = 60_000;
// Room for a large window's PNG before it's shrunk to what the model takes.
export const SCREENSHOT_BYTES = 24_000_000;

const TOO_MANY_NODES =
  'The page has more than 60,000 accessibility nodes, too many to snapshot, and interactive and within only filter the tree after Chrome sends all of it. See the page with a screenshot instead.';

export const SNAPSHOT_TOO_LARGE =
  'The page is too large to snapshot: Chrome’s accessibility tree passed 32 MB, and interactive and within only filter it after Chrome sends all of it. See the page with a screenshot instead.';

export const SCREENSHOT_TOO_LARGE =
  'The screenshot is too large: Chrome’s image passed 24 MB. Read the page with a snapshot instead.';

export const tooLarge = (instead: string) => (error: unknown) => {
  throw error instanceof ResponseTooLarge ? new Error(instead, { cause: error }) : error;
};

export const ADDRESS_REFUSED =
  "The pane on the other computer opens only web addresses, not that computer's files or its loopback addresses, so nothing happened.";

// Chrome resolves the name again itself, so a name that rebinds between the two still gets through.
export const offThisComputer = async (value: string, resolve?: ResolveHost) => {
  const url = URL.parse(value);

  if (url === null || !['http:', 'https:'].includes(url.protocol)) return false;

  const hosts = resolve ? await reachedHosts(url.hostname, resolve) : [url.hostname];

  return !hosts.some(isThisComputer);
};

// Chrome runs outside the sandbox, so only a conversation outside it opens local files.
export const webUrl = async (
  value: string,
  { sandboxed, relayed, resolve }: Pick<BrowserConfig, 'sandboxed' | 'relayed' | 'resolve'>,
) => {
  const url = new URL(value);

  if (relayed && !(await offThisComputer(url.href, resolve))) {
    throw new BrowserRefusal(ADDRESS_REFUSED, { code: 'refused', reason: 'address' });
  }

  const file = url.protocol === 'file:' && !sandboxed;

  if (!file && !['http:', 'https:'].includes(url.protocol)) {
    throw new Error(
      sandboxed
        ? 'A sandboxed conversation opens only HTTP(S) addresses.'
        : 'Only HTTP(S) and file:// addresses open in the browser.',
    );
  }

  return url;
};

const MAX_ADDRESS = 8192;

const identifier = (max: number) => shownText(max, /\p{Cc}/u).check(z.minLength(1));

const IdentifierSchema = identifier(2048);

const AddressSchema = identifier(MAX_ADDRESS);

const TargetIdSchema = identifier(200);

const text = (value: unknown, schema = IdentifierSchema) =>
  parseOrThrow(schema, value, () => new Error('Invalid browser identifier or URL.'));

const TooLongAddressSchema = z.string().check(z.minLength(MAX_ADDRESS + 1));

const isTooLong = (value: unknown): value is string =>
  TooLongAddressSchema.safeParse(value).success;

const addressTooLong = () =>
  new Error(
    `The page's address is longer than ${MAX_ADDRESS} characters, more than the screen tool reads. Open a shorter address.`,
  );

const address = (value: unknown) => {
  if (isTooLong(value)) throw addressTooLong();

  return text(value, AddressSchema);
};

const ARRIVING_MS = 2000;

export const frame = async (cdp: Cdp): Promise<PageFrame> => {
  const deadline = Date.now() + ARRIVING_MS;
  let current = (await frameTree(cdp.send)).frame;

  // oxlint-disable-next-line visor/comments -- what Chrome says of a page before its first document
  // A page that was just opened has an empty address for a moment.
  while (current.url === '' && Date.now() < deadline) {
    await Bun.sleep(50);
    current = (await frameTree(cdp.send)).frame;
  }

  return { id: text(current.id), loaderId: text(current.loaderId), url: address(current.url) };
};

// oxlint-disable-next-line visor/comments -- an app's own router changes the address without loading another document
const documentOf = ({ id, loaderId, url }: PageFrame) => `${id} ${loaderId} ${new URL(url).origin}`;

export const sameDocument = (one: PageFrame, two: PageFrame) => documentOf(one) === documentOf(two);

export type Scope = ScopeState & { config: BrowserConfig };

type Scrub = (value: string) => string;

const redactor = (privateValues: Set<string>): Scrub => {
  const values = [...privateValues].sort((a, b) => b.length - a.length);

  if (values.length > 512 || values.join('').length > 65_536) {
    throw new Error('Too many private field values to produce a safe snapshot.');
  }

  const pattern = values.length
    ? new RegExp(values.map(escapeStringRegexp).join('|'), 'gu')
    : undefined;

  return (value: string) => (pattern ? value.replace(pattern, '[redacted]') : value);
};

// oxlint-disable-next-line visor/comments -- quoting and cutting both change how a secret is spelled
/** Quotes the page's own words, with what Visor filled in taken out before anything changes them. */
export const quoted = (
  { privateValues }: Pick<Scope, 'privateValues'>,
  words: string,
  most: number,
) => JSON.stringify(redactor(privateValues)(words).replaceAll(/\s+/g, ' ').trim().slice(0, most));

const logger = getLogger(['visor', 'browser', 'tools']);

export const logFailure = (privateValues: Set<string>, message: string, error: unknown) =>
  logger.warn(`${message}: {reason}`, {
    reason: redactor(privateValues)(error instanceof Error ? error.message : String(error)),
  });

export const output = (
  privateValues: Set<string>,
  value: unknown,
  scrub = redactor(privateValues),
) => ({
  output: [
    {
      type: 'text' as const,
      text:
        typeof value === 'string'
          ? scrub(value)
          : JSON.stringify(value, (_key, item: unknown) =>
              typeof item === 'string' ? scrub(item) : item,
            ),
    },
  ],
});

const browserEndpoint = (config: BrowserConfig) => {
  if (!config.chromeEndpoint) throw new Error('Browser tools are disabled without a browser.');

  return endpointUrl(config.chromeEndpoint);
};

export const assertBrowser = (config: BrowserConfig) => {
  if (config.transport) return;

  browserEndpoint(config);
};

const PageEntrySchema = z.object({
  type: z.optional(z.unknown()),
  id: z.optional(z.unknown()),
  url: z.optional(z.unknown()),
  webSocketDebuggerUrl: z.optional(z.unknown()),
});

const validateTargetId = (raw: unknown) => {
  const id = text(raw, TargetIdSchema);

  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid Chrome target identifier.');

  return id;
};

const listedPage = async (
  config: BrowserConfig,
  id: string,
  value: unknown,
  target: () => CdpTargetHandle,
): Promise<Page | TooLongPage | undefined> => {
  const tooLong = isTooLong(value);
  const url = tooLong ? value : text(value, AddressSchema);

  try {
    await webUrl(url, config);

    const page = { id, url, target: target() };

    return tooLong ? { id, url: undefined } : page;
  } catch {
    return undefined;
  }
};

const transportPages = async (
  config: BrowserConfig,
  transport: CdpTransport,
  owned: Set<string> | undefined,
  signal: AbortSignal,
) => {
  const list = await transport.listTargets(signal);
  const result: (Page | TooLongPage)[] = [];

  for (const entry of list) {
    if (result.length === 200) break;

    const id = validateTargetId(entry.id);

    if (owned && !owned.has(id)) continue;

    const page = await listedPage(config, id, entry.url, () => entry.connect);

    if (page) result.push(page);
  }

  return result;
};

const chromePages = async (
  config: BrowserConfig,
  owned: Set<string> | undefined,
  deadline: AbortSignal,
) => {
  const endpoint = browserEndpoint(config);
  const list = await targetList(endpoint, deadline);

  const result: (Page | TooLongPage)[] = [];

  for (const entry of list) {
    if (result.length === 200) break;

    const reported = parseReply(PageEntrySchema, entry);

    if (reported.type !== 'page') continue;

    const id = validateTargetId(reported.id);

    // oxlint-disable-next-line visor/comments -- Chrome lists a page it just opened before it has its address
    if ((owned && !owned.has(id)) || reported.url === '') continue;

    const page = await listedPage(config, id, reported.url, () =>
      debuggerUrl(text(reported.webSocketDebuggerUrl, AddressSchema), endpoint, id),
    );

    if (page) result.push(page);
  }

  return result;
};

export const hasBrowser = ({ transport, chromeEndpoint }: BrowserConfig) =>
  transport !== undefined || Boolean(chromeEndpoint);

const allPages = async (config: BrowserConfig, signal?: AbortSignal) => {
  const owned = await config.owned?.list();

  if (owned?.size === 0) return [];

  const deadline = signal ?? AbortSignal.timeout(10_000);

  const found = await (config.transport
    ? transportPages(config, config.transport, owned, deadline)
    : chromePages(config, owned, deadline));

  const order = [...(owned ?? [])];

  return found.sort((one, two) => order.indexOf(one.id) - order.indexOf(two.id));
};

export const pages = async (config: BrowserConfig, signal?: AbortSignal): Promise<Page[]> => {
  const listed = await allPages(config, signal);
  const found = listed.filter((page) => page.url !== undefined);

  if (listed.length && !found.length) throw addressTooLong();

  return found;
};

const connected = async <T>(
  config: BrowserConfig,
  pageId: string,
  signal: AbortSignal | undefined,
  work: (
    cdp: Cdp,
    current: PageFrame,
    target: CdpTargetHandle,
    known: ReadonlySet<string>,
  ) => Promise<T>,
  maxBytes?: number,
) => {
  const listed = await allPages(config, signal);
  const page = listed.find((item) => item.id === pageId);

  if (!page) {
    throw new BrowserRefusal(
      'Browser page not found. List this conversation’s screens with the list action.',
      { code: 'not-found' },
    );
  }

  if (page.url === undefined) throw addressTooLong();

  const cdp = await openCdp(page.target, signal ?? AbortSignal.timeout(30_000), { maxBytes });

  try {
    return await work(cdp, await frame(cdp), page.target, new Set(listed.map(({ id }) => id)));
  } finally {
    cdp.close();
  }
};

// oxlint-disable-next-line visor/comments -- Chrome shows its own error page at this address
const couldNotLoad = ({ url }: PageFrame) => url.startsWith('chrome-error:');

const isHidden = async (cdp: Cdp, current: PageFrame) =>
  (await evaluate(cdp.send, {
    expression: 'document.hidden',
    contextId: await browserWorld(cdp, current.id),
    returnByValue: true,
  }).catch((error: unknown) => {
    if (!(error instanceof CommandFailed)) throw error;
  })) === true;

export const withPage = <T>(
  config: BrowserConfig,
  pageId: string,
  signal: AbortSignal | undefined,
  work: (cdp: Cdp, current: PageFrame, known: ReadonlySet<string>) => Promise<T>,
  maxBytes?: number,
) =>
  connected(
    config,
    pageId,
    signal,
    async (cdp, current, target, known) => {
      if (couldNotLoad(current)) throw new NavigationFailed(undefined);

      await webUrl(current.url, config);

      if (isAwake(pageId) || (await isHidden(cdp, current))) await keepAwake(pageId, target);

      return work(cdp, current, known);
    },
    maxBytes,
  );

export const safeUrl = (value: string) => {
  const url = new URL(value);

  url.search = '';
  url.hash = '';

  return url.href;
};

const navigationError = (error: unknown, url: string) => {
  const page = `The page at ${safeUrl(url)}`;

  if (error instanceof CommandTimedOut && error.method === 'Page.navigate') {
    return new Error(
      `${page} took too long to start loading. The browser is open and the page may still load: find it with the list action, then take a snapshot or navigate again, and check the page’s server.`,
      { cause: error },
    );
  }

  if (error instanceof NavigationFailed) {
    return new Error(
      `${page} couldn't load${error.reason ? ` (${error.reason})` : ''}. The browser is open: check the page’s server, then navigate again on the page the list action shows.`,
      { cause: error },
    );
  }

  return error;
};

export const timedStep = async <T>(tool: string, work: () => Promise<T>, url: string) => {
  const started = performance.now();

  try {
    return await work();
  } catch (error) {
    logger.warn(`${tool} failed after {ms} ms: {reason}`, {
      ms: Math.round(performance.now() - started),
      reason: error instanceof Error ? error.message : String(error),
    });

    throw navigationError(error, url);
  }
};

const arrivedQuietly = (cdp: Cdp, frameId: string, loading: Loading) =>
  readable(cdp, () => browserWorld(cdp, frameId), loading, {
    at: performance.now(),
    changed: true,
    reacts: false,
  });

export const navigatePage = async (
  { config, numbering }: Pick<Scope, 'config' | 'numbering'>,
  pageId: string,
  value: string,
  signal: AbortSignal | undefined,
) => {
  numbering.delete(pageId);

  const { href: url } = await webUrl(value, config);

  assertBrowser(config);

  return connected(
    config,
    pageId,
    signal,
    async (cdp, current) => {
      if (!couldNotLoad(current)) await webUrl(current.url, config);

      const loading = await watchLoading(cdp);

      await answerDialogs(cdp, agreesToLeave);
      await timedStep('screen navigate', () => navigateTo(cdp, url), url);
      await arrivedQuietly(cdp, current.id, loading);

      const after = await frame(cdp);

      await webUrl(after.url, config);

      return `loaded ${safeUrl(after.url)}`;
    },
    WAITING_BYTES,
  );
};

export const arrived = async (
  { config, patienceMs }: Pick<Scope, 'config' | 'patienceMs'>,
  pageId: string,
  url: string,
  signal: AbortSignal | undefined,
) => {
  const deadline = Date.now() + patienceMs;

  while (!(await allPages(config, signal)).some((page) => page.id === pageId)) {
    if (Date.now() >= deadline) return `${safeUrl(url)} is still loading`;

    await Bun.sleep(100);
  }

  return timedStep(
    'screen open',
    () =>
      withPage(
        config,
        pageId,
        signal,
        async (cdp, current) => {
          const loading = await watchLoading(cdp);

          await loadedBefore(cdp, current.loaderId);
          await arrivedQuietly(cdp, current.id, loading);

          return `opened ${safeUrl((await frame(cdp)).url)}`;
        },
        WAITING_BYTES,
      ),
    url,
  );
};

export const browserWorld = (cdp: Cdp, frameId: string) =>
  isolatedWorld(cdp.send, frameId, 'visor-browser');

export const isolatedObject = async (cdp: Cdp, frameId: string, backendNodeId: number) =>
  text(
    await resolveNode(cdp.send, {
      backendNodeId,
      executionContextId: await browserWorld(cdp, frameId),
    }),
  );

const heldInFields = (tree: AxNode[]) => {
  const hidden = new Set<string>();
  const byId = new Map(tree.map((ax) => [ax.nodeId, ax]));

  const inside = tree.flatMap((ax) =>
    ax.properties.some((property) => property?.name === 'editable') ||
    ['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'].includes(String(ax.role.value))
      ? ax.childIds
      : [],
  );

  while (inside.length) {
    const id = inside.pop();

    if (id === undefined || hidden.has(id)) continue;

    hidden.add(id);
    inside.push(...(byId.get(id)?.childIds ?? []));
  }

  return hidden;
};

const AxNodesSchema = z.array(AxNodeSchema);

const AxTreeSchema = z.object({
  nodes: z.catch(z.optional(z.array(z.unknown())), undefined),
});

const pageNumbering = (
  { numbering, counter }: Pick<ScopeState, 'numbering' | 'counter'>,
  pageId: string,
  current: PageFrame,
) => {
  const known = numbering.get(pageId);

  const document = documentOf(current);

  if (known?.document === document && known.byBackend.size < 20_000) return known;

  const fresh: Numbering = {
    document,
    counter,
    byBackend: new Map(),
    elements: new Map(),
  };

  numbering.set(pageId, fresh);

  return fresh;
};

const readTree = async (
  { privateValues }: Pick<Scope, 'privateValues'>,
  cdp: Cdp,
  current: PageFrame,
  page: Numbering,
  within?: string,
) => {
  const { nodes: axNodes } = parseReply(
    AxTreeSchema,
    await cdp.send('Accessibility.getFullAXTree', { frameId: current.id }),
  );

  if (!axNodes) throw new Error('Invalid accessibility snapshot.');

  if (axNodes.length > MAX_AX_NODES) throw new Error(TOO_MANY_NODES);

  const tree = parseReply(AxNodesSchema, axNodes);
  const scrub = redactor(privateValues);
  const title = tree.find((ax) => ax.role.value === 'RootWebArea')?.name.value ?? '';

  return {
    ...formatTree(tree, heldInFields(tree), scrub, page, { within }),
    title: scrub(title).replaceAll(/\s+/g, ' ').trim().slice(0, 200),
    scrub,
  };
};

type Asked = { node: string; wanted: Wanted; wholeName?: boolean };

type Tree = Awaited<ReturnType<typeof readTree>>;

const candidates = (tree: Tree, wanted: Exclude<Wanted, { ref: string }>, wholeName = false) => {
  const found = matching(tree, wanted, { wholeName });

  return found.length || !wanted.or ? found : matching(tree, wanted.or, { wholeName });
};

type Located = { ref: string; backend: number; role: string; name: string };

export const locate = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  current: PageFrame,
  { node, wanted, wholeName }: Asked,
): Promise<Located | BrowserRefusal> => {
  const page = pageNumbering(scope, pageId, current);

  const numbered = (ref: string) => {
    const element = page.elements.get(ref);

    return element
      ? { ref, ...element }
      : new BrowserRefusal(
          `Stale browser node: ${ref} isn't on the page as it is now. Name the element instead, like button "Save", or take a fresh snapshot.`,
          { code: 'refused', reason: 'stale' },
        );
  };

  if ('ref' in wanted) return numbered(wanted.ref);

  const tree = await readTree(scope, cdp, current, page);
  const [first, ...others] = candidates(tree, wanted, wholeName);

  if (!first) {
    return wanted.selector
      ? new BrowserRefusal(notASelector(node), { code: 'refused', reason: 'selector' })
      : new BrowserRefusal(noneMatch(node, tree, wanted.or ?? wanted, scope.patienceMs / 1000), {
          code: 'refused',
          reason: 'missing',
        });
  }

  return others.length
    ? new BrowserRefusal(severalMatch(node, tree, [first, ...others]), {
        code: 'refused',
        reason: 'several',
      })
    : numbered(first.ref);
};

const POLL_MS = 250;

const PASSING = new Set<ReturnType<typeof reasonOf>>([
  'missing',
  'detached',
  'disabled',
  'covered',
  'unseen',
  'moving',
]);

export const reasonOf = ({ refusal }: BrowserRefusal) =>
  refusal.code === 'refused' ? refusal.reason : undefined;

export const patiently = async <T>(
  { patienceMs }: Pick<Scope, 'patienceMs'>,
  attempt: () => Promise<T | BrowserRefusal>,
): Promise<T> => {
  const deadline = Date.now() + patienceMs;

  for (;;) {
    const started = Date.now();
    const result = await attempt();

    if (!(result instanceof BrowserRefusal)) return result;

    if (!PASSING.has(reasonOf(result)) || Date.now() >= deadline) throw result;

    await Bun.sleep(Math.max(POLL_MS, Date.now() - started));
  }
};

export type SnapshotOptions = {
  interactive?: boolean;
  within?: string;
  find?: string;
  changes?: boolean;
  waitFor?: string;
  whole?: boolean;
};

const SHOWN_CHARS = 16_000;
const WHOLE_CHARS = 400_000;
const CHANGES_SHOWN = { added: 60, removed: 15 };

const said = (lines: readonly string[], { role, name }: { role?: string; name: string }) => {
  const text = name.toLowerCase();

  return lines.some(
    (line) =>
      line.toLowerCase().includes(text) && (!role || line.trimStart().startsWith(`- ${role} `)),
  );
};

const shows = (scope: Scope, pageId: string, cdp: Cdp, awaited: string) => {
  const wanted = readWanted(awaited);

  return patiently(scope, async () => {
    const current = await frame(cdp);

    await webUrl(current.url, scope.config);

    const tree = await readTree(scope, cdp, current, pageNumbering(scope, pageId, current));

    if ('ref' in wanted || candidates(tree, wanted).length || said(tree.lines, wanted)) return true;

    return new BrowserRefusal(
      `${awaited} didn't appear within ${scope.patienceMs / 1000} seconds. The page shows:\n${folded(outline(tree.items), 3000).join('\n')}`,
      { code: 'refused', reason: 'missing' },
    );
  });
};

const headerOf = ({ url }: PageFrame, { title, scrub }: Tree) =>
  [scrub(safeUrl(url)), ...(title ? [JSON.stringify(title)] : [])].join(' ');

export type Reading = { current: PageFrame; header: string; lines: string[] };

const untouched = async (cdp: Cdp, scope: Scope, current: PageFrame) => {
  const latest = await frame(cdp);

  await webUrl(latest.url, scope.config);

  if (!sameDocument(current, latest)) {
    throw new Error('The page moved to another address while it was being read. Try again.');
  }

  return latest;
};

export const readPage = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  settling?: { loading: Loading; acted: Acted },
): Promise<Reading> => {
  if (settling) {
    const world = async () => browserWorld(cdp, (await frame(cdp)).id);

    await readable(cdp, world, settling.loading, settling.acted);
  }

  const current = await frame(cdp);

  if (couldNotLoad(current)) throw new NavigationFailed(undefined);

  await webUrl(current.url, scope.config);

  const page = pageNumbering(scope, pageId, current);
  const tree = await readTree(scope, cdp, current, page);

  return { current, header: headerOf(current, tree), lines: wholeText(outline(tree.items)) };
};

const viewOf = (interactive = false, within = '') => `${interactive}:${within}`;

const afterLastStep = async ({ acted }: Scope, pageId: string, cdp: Cdp) => {
  const last = acted.get(pageId);

  if (!last) return;

  const world = async () => browserWorld(cdp, (await frame(cdp)).id);
  const loading = await watchLoading(cdp);

  await evaluate(cdp.send, { expression: KEEP_WATCHING, contextId: await world() });
  await readable(cdp, world, loading, last);
  acted.delete(pageId);
};

const snapshotLines = (
  lines: ReturnType<typeof outline>,
  { find, whole }: Pick<SnapshotOptions, 'find' | 'whole'>,
) => {
  const limit = whole ? WHOLE_CHARS : SHOWN_CHARS;

  if (find === undefined) return folded(lines, limit);

  const found = linesWith(lines, find);

  return found.length
    ? folded(found, limit)
    : [`Nothing on the page says ${JSON.stringify(find)}. It has ${lines.length} lines.`];
};

export const snapshotPage = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  { interactive, within: node, changes, waitFor, ...shown }: SnapshotOptions,
) => {
  await afterLastStep(scope, pageId, cdp);

  if (waitFor) await shows(scope, pageId, cdp, waitFor);

  const current = await frame(cdp);

  await webUrl(current.url, scope.config);

  const page = pageNumbering(scope, pageId, current);

  const within = node
    ? (
        await patiently(scope, () =>
          locate(scope, pageId, cdp, current, { node, wanted: readWanted(node) }),
        )
      ).ref
    : undefined;

  const tree = await readTree(scope, cdp, current, page, within);
  const header = headerOf(await untouched(cdp, scope, current), tree);
  const lines = outline(tree.items, { interactive });
  const text = wholeText(lines);
  const view = viewOf(interactive, within);
  const previous = changes && page.view === view ? page.lines : undefined;

  page.lines = text;
  page.view = view;

  if (!previous) return [header, ...snapshotLines(lines, shown)].join('\n');

  const changed = changesIn(previous, text, CHANGES_SHOWN);

  return changed.length
    ? [header, 'changes since your last snapshot:', ...changed].join('\n')
    : `${header}\nunchanged since your last snapshot`;
};

// True once the document has loaded and drawn a frame since. A hidden page draws none, so the
// timer answers for it, well inside the time Chrome gets to reply to a command.
const PAINTED = `new Promise((resolve) => {
  if (document.readyState !== 'complete') return resolve(false);
  if (document.hidden) return resolve(true);
  setTimeout(() => resolve(true), 500);
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
})`;

const SETTLE_MS = 5000;

const painted = async (cdp: Cdp, frameId: string) => {
  const deadline = Date.now() + SETTLE_MS;

  while (Date.now() < deadline) {
    try {
      const value = await evaluate(cdp.send, {
        expression: PAINTED,
        contextId: await browserWorld(cdp, frameId),
        awaitPromise: true,
        returnByValue: true,
      });

      if (value === true) return;
    } catch (error) {
      // A navigation takes the document away mid-question; the next one asks its replacement.
      if (!(error instanceof CommandFailed)) throw error;
    }

    await Bun.sleep(100);
  }
};

const FRAME_NODE = `async function() {
  const drawn = () => new Promise((resolve) => { setTimeout(resolve, 100); requestAnimationFrame(resolve); });
  const seen = this.getBoundingClientRect();
  if (seen.x < 0 || seen.y < 0 || seen.right > innerWidth || seen.bottom > innerHeight) {
    const block = seen.height > innerHeight ? 'start' : 'center';
    this.scrollIntoView({ block, inline: 'nearest', behavior: 'instant' });
  }
  await drawn();
  await drawn();
  const { x, y, width, height } = this.getBoundingClientRect();
  const left = Math.max(0, x - 8);
  const top = Math.max(0, y - 8);
  const shown = {
    x: left + scrollX,
    y: top + scrollY,
    width: Math.min(innerWidth, x + width + 8) - left,
    height: Math.min(innerHeight, y + height + 8) - top,
    whole: height <= innerHeight && width <= innerWidth,
  };
  return width && height && shown.width > 0 && shown.height > 0 ? shown : null;
}`;

const FramedSchema = z.object({
  result: z.object({
    value: z.nullable(
      z.object({
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
        whole: z.boolean(),
      }),
    ),
  }),
});

const MEASURE = `({
  width: innerWidth,
  height: innerHeight,
  scale: devicePixelRatio,
  top: Math.round(scrollY),
  page: document.documentElement.scrollHeight,
})`;

const MeasuredSchema = z.object({
  width: z.number(),
  height: z.number(),
  scale: z.number(),
  top: z.number(),
  page: z.number(),
});

export type ShotOptions = {
  node?: string;
  detail?: boolean;
};

export type Shot = {
  data: string;
  size?: ShownSize;
  note?: string;
};

const frameNode = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  current: PageFrame,
  node: string,
) => {
  const { backend } = await patiently(scope, () =>
    locate(scope, pageId, cdp, current, { node, wanted: readWanted(node) }),
  );

  const framed = parseReply(
    FramedSchema,
    await cdp.send('Runtime.callFunctionOn', {
      objectId: await isolatedObject(cdp, current.id, backend),
      functionDeclaration: FRAME_NODE,
      awaitPromise: true,
      returnByValue: true,
    }),
  ).result.value;

  if (!framed) throw refused('unseen');

  return framed;
};

const cutOff = 'It is larger than the window, so the picture shows only part of it.';

export const capture = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  { node, detail = false }: ShotOptions = {},
): Promise<Shot> => {
  await afterLastStep(scope, pageId, cdp);
  await painted(cdp, (await frame(cdp)).id);

  const current = await frame(cdp);

  await webUrl(current.url, scope.config);

  const framed = node ? await frameNode(scope, pageId, cdp, current, node) : undefined;

  const view = parseReply(
    MeasuredSchema,
    await evaluate(cdp.send, {
      expression: MEASURE,
      contextId: await browserWorld(cdp, current.id),
      returnByValue: true,
    }),
  );

  if (framed) {
    const { whole, ...clip } = framed;

    const data = await captureScreenshot(cdp.send, {
      clip: { ...clip, scale: detail ? 1 : 1 / view.scale },
    });

    await untouched(cdp, scope, current);

    return { data, ...(whole ? {} : { note: cutOff }) };
  }

  // oxlint-disable-next-line visor/comments -- how Chrome captures a clip
  // A clip would resize the view for a moment, which the owner sees when the page is on screen.
  const data = await captureScreenshot(cdp.send, { optimizeForSpeed: true });

  await untouched(cdp, scope, current);

  const bottom = view.top + view.height;

  return {
    data,
    ...(detail ? {} : { size: { width: view.width, height: view.height } }),
    ...(view.page > view.height + 1
      ? { note: `Shows ${view.top} to ${bottom} of the page's ${view.page} pixels.` }
      : {}),
  };
};

export const saveScreenshot = async (
  path: string,
  data: string,
  api: ToolExecutionApi,
  context: Context,
  confinement: Confinement,
) => {
  const env = await conversationEnvironment({ api, context, confinement });

  const failed = `Couldn't save the screenshot to ${path}.`;
  const target = await env.absolutePath(path.replace(/^@/, ''), context);

  if (!target.ok) throw new Error(failed);

  const written = await env.writeFile(target.value, Buffer.from(data, 'base64'), context);

  if (!written.ok) throw new Error(failed);

  return target.value;
};

export const screenParameter = str({
  minLength: 1,
  maxLength: 200,
  description:
    'A screen from the list action: a browser page or a device. Left out, it is your newest page.',
});

export const nodeParameter = str({
  minLength: 1,
  maxLength: PANE_NODE_CHARS,
  description:
    'The element as a snapshot names it, like `button "Save"`, or its number, like `e4`.',
});

export const newestPage = async (config: BrowserConfig, signal?: AbortSignal) => {
  const newest = hasBrowser(config) ? (await allPages(config, signal)).at(-1) : undefined;

  if (!newest) throw new Error('No page is open yet. Open one with the open action.');

  return newest.id;
};

export const pageOf = (screen: string) => {
  const named = parseScreen(screen);

  if (named.kind === 'device') {
    throw new Error(
      'That screen is a device, and this action works on browser pages. A device takes screenshot, click, type, swipe and press.',
    );
  }

  return named.id;
};
