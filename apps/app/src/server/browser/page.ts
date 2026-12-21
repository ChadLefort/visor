import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { str } from '@earendil-works/pi-schema';
import { getLogger } from '@logtape/logtape';
import { LOOPBACK_HOSTS } from '@visor/shared/network';
import { shownText } from '@visor/shared/shown-text';
import { parseOrThrow } from '@visor/shared/wire';
import escapeStringRegexp from 'escape-string-regexp';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { PanePageRefusalSchema } from '~/server/browser/relay/pane-refusal';
import type { PanePageRefusal } from '~/server/browser/relay/pane-refusal';
import { PANE_NODE_CHARS } from '~/server/browser/relay/pane-relay';
import { parseScreen } from '~/server/devices/screens';
import type { Confinement } from '~/server/files/confinement';
import type { ShownSize } from '~/server/images/screenshot';
import type { Config } from '~/server/runtime/config';
import { conversationEnvironment } from '~/server/sandbox/tools';
import type { Vault } from '~/server/vault/bitwarden';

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
import { matching, noneMatch, readWanted, severalMatch } from './elements';
import type { Wanted } from './elements';
import { isThisComputer, reachedHosts } from './local-address';
import type { ResolveHost } from './local-address';
import { BrowserRefusal } from './refusal';
import { loadedBefore, NOTICE_CHANGES, settled, watchLoading } from './settle';
import { AxNodeSchema, changedLines, formatTree, MAX_LINES } from './snapshot';
import type { AxNode, Numbering } from './snapshot';

export type OwnedPages = {
  list: () => Promise<Set<string>>;
  open: (url: string, signal?: AbortSignal) => Promise<{ page: string; chrome?: BrowserConfig }>;
};

export type BrowserConfig = Pick<Config, 'chromeEndpoint'> & {
  transport?: CdpTransport;
  workspace?: string;
  // oxlint-disable-next-line visor/comments -- Chrome runs on the host and reads its files
  // A sandboxed conversation's browser stays on the web, since Chrome reads files outside its VM.
  sandboxed?: boolean;
  owned?: OwnedPages;
  relayed?: true;
  /** Resolves a lent pane's addresses on the computer lending it, so no name leads back to it. */
  resolve?: ResolveHost;
  vault?: Vault;
};

type Page = { id: string; url: string; target: CdpTargetHandle };

type Frame = { id: string; loaderId: string; url: string };

export type PageMemory = { numbering: LRUCache<string, Numbering> };

export const newPageMemory = (): PageMemory => ({ numbering: new LRUCache({ max: 16 }) });

export type ScopeState = PageMemory & {
  /** The size each device's last screenshot was shown at, which its clicks and swipes point into. */
  shown: Map<string, ShownSize>;
  privateValues: Set<string>;
  counter: Numbering['counter'];
  patienceMs: number;
};

export const PATIENCE_MS = 10_000;

// Big documentation and app pages send several megabytes of accessibility tree.
const SNAPSHOT_BYTES = 32_000_000;
const WAITING_BYTES = SNAPSHOT_BYTES * 4;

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

const MUTATION_RESULTS = {
  click: 'clicked',
  fill: 'filled',
  credential: 'filled credential field',
  'login-username': 'filled username',
  'login-password': 'filled password',
  'login-code': 'filled one-time code',
  'new-password': 'filled new password',
} as const;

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

// A page's own address, which a page can make as long as it likes.
const address = (value: unknown) => {
  if (TooLongAddressSchema.safeParse(value).success) {
    throw new Error(
      `The page's address is longer than ${MAX_ADDRESS} characters, more than the screen tool reads. Open a shorter address.`,
    );
  }

  return text(value, AddressSchema);
};

const ARRIVING_MS = 2000;

const frame = async (cdp: Cdp): Promise<Frame> => {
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
const documentOf = ({ id, loaderId, url }: Frame) => `${id} ${loaderId} ${new URL(url).origin}`;

const sameDocument = (one: Frame, two: Frame) => documentOf(one) === documentOf(two);

// The isolated-world function checks the live document in the same task as the mutation, and
// answers with one of REFUSALS' words, or `done`.
// File credentials only ever go to local pages, and vault logins only to their own sites.
const MUTATE = `function(action, value, expectedUrl, sites) {
  const local = ${JSON.stringify(LOOPBACK_HOSTS)}.includes(location.hostname) ||
    location.hostname.endsWith('.localhost');
  if (!this.isConnected) return 'detached';
  if (this.ownerDocument !== document || window !== window.top) return 'frame';
  if (location.href !== expectedUrl) return 'moved';
  if (!/^(https?|file):$/.test(location.protocol)) return 'scheme';
  if (action === 'credential' && !local) return 'not-local';
  const host = location.hostname.replace(/^www\\./, '');
  const vault = action.startsWith('login-') || action === 'new-password';
  if (vault && !((local || location.protocol === 'https:') &&
      sites.some(site => host === site || host.endsWith('.' + site)))) return 'wrong-site';
  if (this.disabled) return 'disabled';
  if (this.readOnly) return 'read-only';
  if (action === 'click') {
    ${NOTICE_CHANGES}
    this.click();
    return 'done';
  }
  const input = this instanceof HTMLInputElement;
  const area = this instanceof HTMLTextAreaElement;
  if (!input && !area) return 'not-field';
  const type = input ? this.type.toLowerCase() : 'textarea';
  const autocomplete = (this.getAttribute('autocomplete') || '').toLowerCase().split(/\\s+/);
  const secret = type === 'password' || autocomplete.some(t =>
    ['current-password','new-password','webauthn'].includes(t));
  if (action === 'fill' && secret) return 'secret';
  if ((action === 'login-password' || action === 'new-password') && type !== 'password') return 'not-password';
  if ((action === 'login-username' || action === 'login-code') && secret) return 'not-plain';
  if (type === 'number' && action !== 'login-code') return 'number';
  if (!['text','email','search','tel','url','password','textarea','number'].includes(type)) return 'input-type';
  const prototype = input ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
  setter.call(this, value);
  this.dispatchEvent(new Event('input', {bubbles: true}));
  this.dispatchEvent(new Event('change', {bubbles: true}));
  return 'done';
}`;

// Why the page side refused, in Visor's words: the page only picks which, never what is said.
export const REFUSALS = {
  detached:
    'That element is no longer on the page, so nothing happened. Take a fresh snapshot and use its number.',
  frame:
    'That element is inside a frame, where the screen tool doesn’t act. Open the frame’s own address, or pick another element.',
  moved:
    'The page moved to another address before the action ran, so nothing happened. Take a fresh snapshot.',
  scheme:
    'The page is no longer a web page or a local file, so nothing happened. Take a fresh snapshot.',
  'not-local':
    'fill_credential fills only on a local page, at a loopback or .localhost address, and this page isn’t one, so nothing was filled.',
  'wrong-site':
    'This page isn’t one of the login’s own sites served over HTTPS, so nothing was filled. Check the page’s address with the list action.',
  disabled:
    'That element is disabled, so nothing happened. Wait for the page to enable it, or take a fresh snapshot.',
  'read-only':
    'That field is read-only, so nothing was filled. Pick another from a fresh snapshot.',
  'not-field':
    'That element isn’t a text field, so nothing was filled. Click it, or pick a field from a fresh snapshot.',
  secret:
    'That is a password or credential field, which type never fills. Fill it with fill_credential and a key name from .env.agent.local, or with the vault tool’s fill_login in a chat with vault logins.',
  'not-password':
    'A password goes only into a password field, and that isn’t one, so nothing was filled. Pick the password field from a fresh snapshot.',
  'not-plain':
    'A username or one-time code doesn’t go into a password field, so nothing was filled. Pick the matching field from a fresh snapshot.',
  number:
    'That is a number field, which only a one-time code fills, so nothing was filled. Click the page’s own controls instead, or ask the owner to fill it.',
  'input-type':
    'That input takes a date, a choice, a file or another value that isn’t typed text, so nothing was filled. Click the page’s own controls instead.',
} as const satisfies Record<PanePageRefusal, string>;

export class Refused extends BrowserRefusal {
  constructor(message: string, reason?: PanePageRefusal) {
    super(message, reason ? { code: 'refused', reason } : { code: 'failed' });
  }
}

const refusal = (answer: unknown) => {
  const reason = PanePageRefusalSchema.safeParse(answer);

  return reason.success
    ? new Refused(REFUSALS[reason.data], reason.data)
    : new Refused(
        'Chrome refused the action, so nothing happened. Take a fresh snapshot and try again.',
      );
};

export type Scope = ScopeState & { config: BrowserConfig };

type Scrub = (value: string) => string;

type Action = keyof typeof MUTATION_RESULTS;

const redactor = (privateValues: Set<string>, hiddenValues: string[] = []): Scrub => {
  const values = [...new Set([...privateValues, ...hiddenValues])].sort(
    (a, b) => b.length - a.length,
  );

  if (values.length > 512 || values.join('').length > 65_536) {
    throw new Error('Too many private field values to produce a safe snapshot.');
  }

  const pattern = values.length
    ? new RegExp(values.map(escapeStringRegexp).join('|'), 'gu')
    : undefined;

  return (value: string) => (pattern ? value.replace(pattern, '[redacted]') : value);
};

const logger = getLogger(['visor', 'browser', 'tools']);

// The page's own error can echo what was typed, so private values are scrubbed before logging.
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
      text: JSON.stringify(value, (_key, item: unknown) =>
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

const transportPages = async (
  config: BrowserConfig,
  transport: CdpTransport,
  owned: Set<string> | undefined,
  signal: AbortSignal,
): Promise<Page[]> => {
  const list = await transport.listTargets(signal);
  const result: Page[] = [];

  for (const entry of list) {
    if (result.length === 200) break;

    const id = validateTargetId(entry.id);

    if (owned && !owned.has(id)) continue;

    const url = address(entry.url);

    try {
      await webUrl(url, config);
      result.push({ id, url, target: entry.connect });
    } catch {
      continue;
    }
  }

  return result;
};

export const pages = async (config: BrowserConfig, signal?: AbortSignal): Promise<Page[]> => {
  const owned = await config.owned?.list();

  if (owned?.size === 0) return [];

  const deadline = signal ?? AbortSignal.timeout(10_000);

  if (config.transport) return transportPages(config, config.transport, owned, deadline);

  const endpoint = browserEndpoint(config);
  const list = await targetList(endpoint, deadline);

  const result: Page[] = [];

  // Other conversations' pages and parked views don't count toward the limit, only this one's.
  for (const entry of list) {
    if (result.length === 200) break;

    const page = parseReply(PageEntrySchema, entry);

    if (page.type !== 'page') continue;

    const id = validateTargetId(page.id);

    // oxlint-disable-next-line visor/comments -- Chrome lists a page it just opened before it has its address
    if ((owned && !owned.has(id)) || page.url === '') continue;

    const url = address(page.url);

    // A page that isn't on the web, or whose debugger isn't this Chrome's, is left out.
    try {
      await webUrl(url, config);
      result.push({
        id,
        url,
        target: debuggerUrl(text(page.webSocketDebuggerUrl, AddressSchema), endpoint, id),
      });
    } catch {
      continue;
    }
  }

  const order = [...(owned ?? [])];

  return result.sort((one, two) => order.indexOf(one.id) - order.indexOf(two.id));
};

const connected = async <T>(
  config: BrowserConfig,
  pageId: string,
  signal: AbortSignal | undefined,
  work: (cdp: Cdp, current: Frame) => Promise<T>,
  maxBytes?: number,
) => {
  const page = (await pages(config, signal)).find((item) => item.id === pageId);

  if (!page) {
    throw new BrowserRefusal(
      'Browser page not found. List this conversation’s screens with the list action.',
      { code: 'not-found' },
    );
  }

  const cdp = await openCdp(page.target, signal ?? AbortSignal.timeout(30_000), { maxBytes });

  try {
    return await work(cdp, await frame(cdp));
  } finally {
    cdp.close();
  }
};

// oxlint-disable-next-line visor/comments -- Chrome shows its own error page at this address
const couldNotLoad = ({ url }: Frame) => url.startsWith('chrome-error:');

export const withPage = <T>(
  config: BrowserConfig,
  pageId: string,
  signal: AbortSignal | undefined,
  work: (cdp: Cdp, current: Frame) => Promise<T>,
  maxBytes?: number,
) =>
  connected(
    config,
    pageId,
    signal,
    async (cdp, current) => {
      if (couldNotLoad(current)) throw new NavigationFailed(undefined);

      await webUrl(current.url, config);

      return work(cdp, current);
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

// A browser step that failed, with how long it took; the reason never holds the address.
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

      await timedStep('screen navigate', () => navigateTo(cdp, url), url);
      await settled(cdp, () => browserWorld(cdp, current.id), loading);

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

  while (!(await pages(config, signal)).some((page) => page.id === pageId)) {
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
          await settled(cdp, () => browserWorld(cdp, current.id), loading);

          return `opened ${safeUrl((await frame(cdp)).url)}`;
        },
        WAITING_BYTES,
      ),
    url,
  );
};

const browserWorld = (cdp: Cdp, frameId: string) =>
  isolatedWorld(cdp.send, frameId, 'visor-browser');

const isolatedObject = async (cdp: Cdp, frameId: string, backendNodeId: number) =>
  text(
    await resolveNode(cdp.send, {
      backendNodeId,
      executionContextId: await browserWorld(cdp, frameId),
    }),
  );

const labelOf = ({ role, name }: { role: string; name: string }) =>
  name ? `${role} ${JSON.stringify(name)}` : role;

const RemoteValueSchema = z.object({ value: z.optional(z.unknown()) });

const CalledSchema = z.object({
  exceptionDetails: z.optional(z.unknown()),
  result: z.optional(z.unknown()),
});

const hiddenContent = (tree: AxNode[]) => {
  const hiddenValues: string[] = [];
  const hiddenNodes = new Set<string>();
  const byId = new Map(tree.map((ax) => [ax.nodeId, ax]));
  const descendants: string[] = [];

  for (const ax of tree) {
    const { value } = ax.value;

    if (value) hiddenValues.push(value);

    const editable = ax.properties.some((property) => property?.name === 'editable');

    if (
      editable ||
      ['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'].includes(String(ax.role.value))
    ) {
      descendants.push(...ax.childIds);
    }
  }

  while (descendants.length) {
    const id = descendants.pop();

    if (id === undefined || hiddenNodes.has(id)) continue;

    hiddenNodes.add(id);
    descendants.push(...(byId.get(id)?.childIds ?? []));
  }

  return { hiddenValues, hiddenNodes };
};

const AxNodesSchema = z.array(AxNodeSchema);

const AxTreeSchema = z.object({
  nodes: z.catch(z.optional(z.array(z.unknown())), undefined),
});

// Numbers last as long as the document, and never repeat on a page, so an old number can't
// name a new element.
const pageNumbering = (
  { numbering, counter }: Pick<ScopeState, 'numbering' | 'counter'>,
  pageId: string,
  current: Frame,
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
  { privateValues }: Scope,
  cdp: Cdp,
  current: Frame,
  page: Numbering,
  { interactive, within, whole }: { interactive?: boolean; within?: string; whole?: boolean },
) => {
  const { nodes: axNodes } = parseReply(
    AxTreeSchema,
    await cdp.send('Accessibility.getFullAXTree', { frameId: current.id }),
  );

  if (!axNodes) throw new Error('Invalid accessibility snapshot.');

  if (axNodes.length > MAX_AX_NODES) throw new Error(TOO_MANY_NODES);

  const tree = parseReply(AxNodesSchema, axNodes);
  const { hiddenValues, hiddenNodes } = hiddenContent(tree);
  const scrub = redactor(privateValues, hiddenValues);

  return { ...formatTree(tree, hiddenNodes, scrub, page, { interactive, within, whole }), scrub };
};

type Act = { action: Action; value: string; sites: string[] };

const inPage = async (
  cdp: Cdp,
  current: Frame,
  { backend }: { backend: number },
  { action, value, sites }: Act,
) => {
  let objectId: string;

  try {
    objectId = await isolatedObject(cdp, current.id, backend);
  } catch (error) {
    if (error instanceof CommandFailed) return refusal('detached');

    throw error;
  }

  // oxlint-disable-next-line visor/comments -- Chrome can lose a page after it acted, so a failure here throws and is never tried again
  const result = parseReply(
    CalledSchema,
    await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: MUTATE,
      arguments: [{ value: action }, { value }, { value: current.url }, { value: sites }],
      returnByValue: true,
    }),
  );

  const answer = result.exceptionDetails
    ? undefined
    : parseReply(RemoteValueSchema, result.result).value;

  return answer === 'done' ? undefined : refusal(answer);
};

type Asked = { node: string; wanted: Wanted; wholeName?: boolean };

const locate = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  current: Frame,
  { node, wanted, wholeName }: Asked,
) => {
  const page = pageNumbering(scope, pageId, current);

  if ('ref' in wanted) {
    return page.elements.has(wanted.ref)
      ? wanted.ref
      : new BrowserRefusal(
          `Stale browser node: ${wanted.ref} isn't on the page as it is now. Name the element instead, like button "Save", or take a fresh snapshot.`,
          { code: 'refused', reason: 'stale' },
        );
  }

  const tree = await readTree(scope, cdp, current, page, { whole: true });
  const [first, ...others] = matching(tree, wanted, { wholeName });

  if (!first) {
    return new BrowserRefusal(noneMatch(node, tree, wanted, scope.patienceMs / 1000), {
      code: 'refused',
      reason: 'missing',
    });
  }

  return others.length
    ? new BrowserRefusal(severalMatch(node, tree, [first, ...others]), {
        code: 'refused',
        reason: 'several',
      })
    : first.ref;
};

const POLL_MS = 250;

const PASSING = new Set<ReturnType<typeof reasonOf>>(['missing', 'detached', 'disabled']);

const reasonOf = ({ refusal }: BrowserRefusal) =>
  refusal.code === 'refused' ? refusal.reason : undefined;

const patiently = async <T>(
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

export const mutate = async (
  scope: Scope,
  pageId: string,
  node: string,
  action: Action,
  value: string,
  signal: AbortSignal | undefined,
  sites: string[] = [],
) =>
  withPage(
    scope.config,
    pageId,
    signal,
    async (cdp) => {
      const loading = await watchLoading(cdp);
      let wanted = readWanted(node);

      return patiently(scope, async () => {
        const current = await frame(cdp);

        await webUrl(current.url, scope.config);

        const ref = await locate(scope, pageId, cdp, current, {
          node,
          wanted,
          wholeName: action === 'click',
        });

        if (ref instanceof BrowserRefusal) return ref;

        const element = pageNumbering(scope, pageId, current).elements.get(ref);

        if (!element) return refusal('detached');

        const refused = await inPage(cdp, current, element, { action, value, sites });

        if (refused) {
          if (reasonOf(refused) === 'detached' && element.name) {
            wanted = { role: element.role, name: element.name };
          }

          return refused;
        }

        const changed = await settled(cdp, () => browserWorld(cdp, current.id), loading);

        return `${MUTATION_RESULTS[action]} ${labelOf(element)}${changed ? '' : '. Nothing on the page has changed yet: snapshot with waitFor what you expect'}`;
      });
    },
    WAITING_BYTES,
  );

type SnapshotOptions = {
  interactive?: boolean;
  within?: string;
  changes?: boolean;
  waitFor?: string;
};

const said = (lines: readonly string[], { role, name }: { role?: string; name: string }) => {
  const text = name.toLowerCase();

  return lines.some(
    (line) =>
      line.toLowerCase().includes(text) && (!role || line.trimStart().startsWith(`- ${role} `)),
  );
};

const snapshotText = (
  header: string,
  lines: string[],
  truncated: boolean,
  previous: string[] | undefined,
) => {
  if (previous) {
    const { added, removed } = changedLines(previous, lines);

    if (!added.length && !removed.length) return `${header}\nunchanged since your last snapshot`;

    return [
      header,
      'changes since your last snapshot:',
      ...(added.length ? ['added:', ...added] : []),
      ...(removed.length ? ['removed:', ...removed] : []),
    ].join('\n');
  }

  return [
    header,
    ...lines,
    ...(truncated
      ? [`(stopped at ${MAX_LINES} lines; snapshot within an element to see the rest)`]
      : []),
  ].join('\n');
};

const shows = (scope: Scope, pageId: string, cdp: Cdp, awaited: string) => {
  const wanted = readWanted(awaited);

  return patiently(scope, async () => {
    const current = await frame(cdp);

    await webUrl(current.url, scope.config);

    const page = pageNumbering(scope, pageId, current);
    const tree = await readTree(scope, cdp, current, page, { whole: true });

    if ('ref' in wanted || matching(tree, wanted).length || said(tree.lines, wanted)) return true;

    return new BrowserRefusal(
      `${awaited} didn't appear within ${scope.patienceMs / 1000} seconds. The page shows:\n${tree.lines.slice(0, 40).join('\n')}`,
      { code: 'refused', reason: 'missing' },
    );
  });
};

export const snapshotPage = async (
  scope: Scope,
  pageId: string,
  cdp: Cdp,
  { interactive, within: node, changes, waitFor }: SnapshotOptions,
) => {
  if (waitFor) await shows(scope, pageId, cdp, waitFor);

  const current = await frame(cdp);

  await webUrl(current.url, scope.config);

  const page = pageNumbering(scope, pageId, current);

  const within =
    node &&
    (await patiently(scope, () =>
      locate(scope, pageId, cdp, current, { node, wanted: readWanted(node) }),
    ));

  const view = `${Boolean(interactive)}:${within ?? ''}`;

  const { lines, truncated, scrub } = await readTree(scope, cdp, current, page, {
    interactive,
    within,
  });

  const latest = await frame(cdp);

  await webUrl(latest.url, scope.config);

  if (!sameDocument(current, latest)) throw new Error('Page changed during snapshot. Retry.');

  const previous = changes && page.view === view ? page.lines : undefined;

  page.lines = lines;
  page.view = view;

  return scrub(
    snapshotText(`page ${pageId} ${scrub(safeUrl(latest.url))}`, lines, truncated, previous),
  );
};

// True once the document has loaded and drawn a frame since. A hidden page draws none, so the
// timer answers for it, well inside the time Chrome gets to reply to a command.
const PAINTED = `new Promise((resolve) => {
  if (document.readyState !== 'complete') return resolve(false);
  if (document.hidden) return resolve(true);
  setTimeout(() => resolve(true), 500);
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
})`;

// A page caught mid-load is a blank image, so the capture gives it this long to finish.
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

export const capture = async (cdp: Cdp, current: Frame) => {
  await painted(cdp, current.id);

  return captureScreenshot(cdp.send, {});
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
  const newest = config.chromeEndpoint ? (await pages(config, signal)).at(-1) : undefined;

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
