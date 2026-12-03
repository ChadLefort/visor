import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { str } from '@earendil-works/pi-schema';
import { getLogger } from '@logtape/logtape';
import { PanePageRefusalSchema } from '@visor/shared/browser/browser-pane-refusal';
import type { PanePageRefusal } from '@visor/shared/browser/browser-pane-refusal';
import { LOOPBACK_HOSTS } from '@visor/shared/network';
import { PositiveIdSchema, shownText } from '@visor/shared/shown-text';
import { parseOrThrow } from '@visor/shared/wire';
import escapeStringRegexp from 'escape-string-regexp';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { parseScreen } from '~/server/devices/screens';
import type { DeviceScreens } from '~/server/devices/screens';
import type { ShownSize } from '~/server/images/screenshot';
import type { Config } from '~/server/runtime/config';
import type { SandboxRule } from '~/server/sandbox/rules';
import { conversationEnvironment } from '~/server/sandbox/tools';
import type { Vault } from '~/server/vault/bitwarden';

import {
  CommandFailed,
  CommandTimedOut,
  connect,
  debuggerUrl,
  endpointUrl,
  metadata,
  navigateTo,
  NavigationFailed,
  parseReply,
  ResponseTooLarge,
} from './cdp';
import type { Cdp } from './cdp';
import { isThisComputer, reachedHosts } from './local-address';
import type { ResolveHost } from './local-address';
import { BrowserRefusal } from './refusal';
import { AxNodeSchema, changedLines, formatTree, MAX_LINES } from './snapshot';
import type { AxNode, Numbering } from './snapshot';

export type OwnedPages = {
  list: () => Promise<Set<string>>;
  open: (url: string, signal?: AbortSignal) => Promise<string>;
};

export type BrowserConfig = Pick<Config, 'chromeEndpoint'> & {
  workspace?: string;
  /** A sandboxed conversation's browser stays on the web, since Chrome could read hidden files. */
  sandboxed?: boolean;
  owned?: OwnedPages;
  relayed?: true;
  /** Resolves a lent pane's addresses on the computer lending it, so no name leads back to it. */
  resolve?: ResolveHost;
  vault?: Vault;
};

type Page = { id: string; url: string; debuggerUrl: URL };

type Frame = { id: string; loaderId: string; url: string };

type Observed = { frame: Frame; nodes: Map<string, number>; created: number };

export type PageMemory = {
  observations: LRUCache<string, Observed>;
  numbering: LRUCache<string, Numbering>;
};

export const newPageMemory = (): PageMemory => ({
  observations: new LRUCache({ max: 16 }),
  numbering: new LRUCache({ max: 16 }),
});

export type ScopeState = PageMemory & {
  devices?: () => DeviceScreens;
  /** The size each device's last screenshot was shown at, which its clicks and swipes point into. */
  shown: Map<string, ShownSize>;
  privateValues: Set<string>;
  counter: Numbering['counter'];
  /** What a sandboxed conversation may not change, since screenshots are saved here. */
  rules: readonly SandboxRule[];
};

// Big documentation and app pages send several megabytes of accessibility tree.
export const SNAPSHOT_BYTES = 32_000_000;
const MAX_AX_NODES = 60_000;
// Room for a large window's PNG before it's shrunk to what the model takes.
export const SCREENSHOT_BYTES = 24_000_000;

const TOO_MANY_NODES =
  'The page has more than 60,000 accessibility nodes, too many to snapshot, and interactive and within only filter the tree after Chrome sends all of it. See the page with screen_screenshot instead.';

export const SNAPSHOT_TOO_LARGE =
  'The page is too large to snapshot: Chrome’s accessibility tree passed 32 MB, and interactive and within only filter it after Chrome sends all of it. See the page with screen_screenshot instead.';

export const SCREENSHOT_TOO_LARGE =
  'The screenshot is too large: Chrome’s image passed 24 MB. Read the page with screen_snapshot instead.';

export const tooLarge = (instead: string) => (error: unknown) => {
  throw error instanceof ResponseTooLarge ? new Error(instead, { cause: error }) : error;
};

const MUTATION_RESULTS = {
  click: 'clicked accessible node',
  fill: 'filled text field',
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
      `The page's address is longer than ${MAX_ADDRESS} characters, more than the screen tools read. Open a shorter address with screen_open.`,
    );
  }

  return text(value, AddressSchema);
};

const FrameTreeSchema = z.object({
  frameTree: z.object({
    frame: z.object({
      id: z.optional(z.unknown()),
      loaderId: z.optional(z.unknown()),
      url: z.optional(z.unknown()),
    }),
  }),
});

const frame = async (cdp: Cdp): Promise<Frame> => {
  const current = parseReply(FrameTreeSchema, await cdp.send('Page.getFrameTree')).frameTree.frame;

  return { id: text(current.id), loaderId: text(current.loaderId), url: address(current.url) };
};

const sameFrame = (one: Frame, two: Frame) =>
  one.id === two.id && one.loaderId === two.loaderId && one.url === two.url;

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
  if (action === 'click') { this.click(); return 'done'; }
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
    'That element is no longer on the page, so nothing happened. Take a fresh screen_snapshot and use its number.',
  frame:
    'That element is inside a frame, where the screen tools don’t act. Open the frame’s own address with screen_open, or pick another element.',
  moved:
    'The page moved to another address before the action ran, so nothing happened. Take a fresh screen_snapshot.',
  scheme:
    'The page is no longer a web page or a local file, so nothing happened. Take a fresh screen_snapshot.',
  'not-local':
    'screen_fill_credential fills only on a local page, at a loopback or .localhost address, and this page isn’t one, so nothing was filled.',
  'wrong-site':
    'This page isn’t one of the login’s own sites served over HTTPS, so nothing was filled. Check the page’s address with screen_list.',
  disabled:
    'That element is disabled, so nothing happened. Wait for the page to enable it, or take a fresh screen_snapshot.',
  'read-only':
    'That field is read-only, so nothing was filled. Pick another from a fresh screen_snapshot.',
  'not-field':
    'That element isn’t a text field, so nothing was filled. Click it with screen_click, or pick a field from a fresh screen_snapshot.',
  secret:
    'That is a password or credential field, which screen_type never fills. Fill it with screen_fill_credential and a key name from .env.agent.local, or with the vault tool’s fill_login in a chat with vault logins.',
  'not-password':
    'A password goes only into a password field, and that isn’t one, so nothing was filled. Pick the password field from a fresh screen_snapshot.',
  'not-plain':
    'A username or one-time code doesn’t go into a password field, so nothing was filled. Pick the matching field from a fresh screen_snapshot.',
  number:
    'That is a number field, which only a one-time code fills, so nothing was filled. Use the page’s own controls with screen_click, or ask the owner to fill it.',
  'input-type':
    'That input takes a date, a choice, a file or another value that isn’t typed text, so nothing was filled. Use the page’s own controls with screen_click.',
} as const satisfies Record<PanePageRefusal, string>;

export class Refused extends BrowserRefusal {
  constructor(message: string, reason?: PanePageRefusal) {
    super(message, reason ? { code: 'refused', reason } : { code: 'failed' });
  }
}

const STALE = { code: 'refused', reason: 'stale' } as const;

const refusal = (answer: unknown) => {
  const reason = PanePageRefusalSchema.safeParse(answer);

  return reason.success
    ? new Refused(REFUSALS[reason.data], reason.data)
    : new Refused(
        'Chrome refused the action, so nothing happened. Take a fresh screen_snapshot and try again.',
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

export const browserEndpoint = (config: BrowserConfig) => {
  if (!config.chromeEndpoint) throw new Error('Browser tools are disabled without a browser.');

  return endpointUrl(config.chromeEndpoint);
};

const ListSchema = z.array(z.unknown());

const PageEntrySchema = z.object({
  type: z.optional(z.unknown()),
  id: z.optional(z.unknown()),
  url: z.optional(z.unknown()),
  webSocketDebuggerUrl: z.optional(z.unknown()),
});

export const pages = async (config: BrowserConfig, signal?: AbortSignal): Promise<Page[]> => {
  const endpoint = browserEndpoint(config);
  const owned = await config.owned?.list();

  if (owned?.size === 0) return [];

  const data = await metadata(endpoint, signal ?? AbortSignal.timeout(10_000));

  const list = parseOrThrow(ListSchema, data, () => new Error('Invalid Chrome page list.'));
  const result: Page[] = [];

  // Other conversations' pages and parked views don't count toward the limit, only this one's.
  for (const entry of list) {
    if (result.length === 200) break;

    const page = parseReply(PageEntrySchema, entry);

    if (page.type !== 'page') continue;

    const id = text(page.id, TargetIdSchema);

    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid Chrome target identifier.');

    if (owned && !owned.has(id)) continue;

    const url = address(page.url);

    // A page that isn't on the web, or whose debugger isn't this Chrome's, is left out.
    try {
      await webUrl(url, config);
      result.push({
        id,
        url,
        debuggerUrl: debuggerUrl(text(page.webSocketDebuggerUrl, AddressSchema), endpoint, id),
      });
    } catch {
      continue;
    }
  }

  return result;
};

export const withPage = async <T>(
  config: BrowserConfig,
  pageId: string,
  signal: AbortSignal | undefined,
  work: (cdp: Cdp, current: Frame) => Promise<T>,
  maxBytes?: number,
) => {
  const page = (await pages(config, signal)).find((item) => item.id === pageId);

  if (!page) {
    throw new BrowserRefusal(
      'Browser page not found. List this conversation’s screens with screen_list.',
      { code: 'not-found' },
    );
  }

  const cdp = await connect(
    page.debuggerUrl,
    signal ?? AbortSignal.timeout(10_000),
    maxBytes ? { maxBytes } : {},
  );

  try {
    const current = await frame(cdp);

    await webUrl(current.url, config);

    return await work(cdp, current);
  } finally {
    cdp.close();
  }
};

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
      `${page} took too long to start loading. The browser is open and the page may still load: find it with screen_list, then take a screen_snapshot or try screen_navigate again, and check the page’s server.`,
      { cause: error },
    );
  }

  if (error instanceof NavigationFailed) {
    return new Error(
      `${page} couldn't load${error.reason ? ` (${error.reason})` : ''}. The browser is open: check the page’s server, then try screen_navigate again on the page screen_list shows.`,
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
  { config, observations }: Pick<Scope, 'config' | 'observations'>,
  pageId: string,
  value: string,
  signal: AbortSignal | undefined,
) => {
  observations.delete(pageId);

  const { href: url } = await webUrl(value, config);

  browserEndpoint(config);

  return withPage(config, pageId, signal, async (cdp) => {
    const latest = await frame(cdp);

    await webUrl(latest.url, config);

    await timedStep('screen_navigate', () => navigateTo(cdp, url), url);

    const after = await frame(cdp);

    await webUrl(after.url, config);

    return 'navigation requested; take a fresh snapshot to verify the rendered destination';
  });
};

const WorldSchema = z.object({ executionContextId: z.optional(z.unknown()) });

const isolatedWorld = async (cdp: Cdp, frameId: string) => {
  const world = parseReply(
    WorldSchema,
    await cdp.send('Page.createIsolatedWorld', {
      frameId,
      worldName: 'visor-browser',
    }),
  );

  return parseOrThrow(
    PositiveIdSchema,
    world.executionContextId,
    () => new Error('Invalid Chrome context.'),
  );
};

const ResolvedSchema = z.object({ object: z.object({ objectId: z.optional(z.unknown()) }) });

const isolatedObject = async (cdp: Cdp, frameId: string, backendNodeId: number) => {
  const resolved = parseReply(
    ResolvedSchema,
    await cdp.send('DOM.resolveNode', {
      backendNodeId,
      executionContextId: await isolatedWorld(cdp, frameId),
    }),
  );

  return text(resolved.object.objectId);
};

const RemoteValueSchema = z.object({ value: z.optional(z.unknown()) });

const EvaluatedSchema = z.object({ result: RemoteValueSchema });

const CalledSchema = z.object({
  exceptionDetails: z.optional(z.unknown()),
  result: z.optional(z.unknown()),
});

export const mutate = async (
  { config, privateValues, observations }: Scope,
  pageId: string,
  node: string,
  action: Action,
  value: string,
  signal: AbortSignal | undefined,
  sites: string[] = [],
) =>
  withPage(config, pageId, signal, async (cdp, current) => {
    const observed = observations.get(pageId);
    const backendNodeId = observed?.nodes.get(node);

    if (
      !observed ||
      !backendNodeId ||
      Date.now() - observed.created > 120_000 ||
      !sameFrame(current, observed.frame)
    ) {
      throw new BrowserRefusal('Stale browser node. Take a fresh snapshot.', STALE);
    }

    const objectId = await isolatedObject(cdp, current.id, backendNodeId);
    const latest = await frame(cdp);

    await webUrl(latest.url, config);

    if (!sameFrame(latest, observed.frame)) {
      throw new BrowserRefusal('Page changed. Take a fresh snapshot.', STALE);
    }

    const result = parseReply(
      CalledSchema,
      await cdp.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: MUTATE,
        arguments: [{ value: action }, { value }, { value: latest.url }, { value: sites }],
        returnByValue: true,
      }),
    );

    const answer = result.exceptionDetails
      ? undefined
      : parseReply(RemoteValueSchema, result.result).value;

    if (answer !== 'done') throw refusal(answer);

    return output(privateValues, MUTATION_RESULTS[action]);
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

type SnapshotOptions = { interactive?: boolean; within?: string; changes?: boolean };

// Numbers last as long as the document, and never repeat on a page, so an old number can't
// name a new element.
const pageNumbering = (
  { numbering, counter }: Pick<ScopeState, 'numbering' | 'counter'>,
  pageId: string,
  current: Frame,
) => {
  const known = numbering.get(pageId);

  if (known?.loaderId === current.loaderId && known.byBackend.size < 20_000) return known;

  const fresh: Numbering = { loaderId: current.loaderId, counter, byBackend: new Map() };

  numbering.set(pageId, fresh);

  return fresh;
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

export const snapshotPage = async (
  { config, privateValues, observations, numbering, counter }: Scope,
  pageId: string,
  cdp: Cdp,
  current: Frame,
  options: SnapshotOptions,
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
  const page = pageNumbering({ numbering, counter }, pageId, current);
  const view = `${Boolean(options.interactive)}:${options.within ?? ''}`;

  const { lines, handles, truncated } = formatTree(tree, hiddenNodes, scrub, page, {
    interactive: options.interactive,
    within: options.within,
  });

  const latest = await frame(cdp);

  await webUrl(latest.url, config);

  if (!sameFrame(current, latest)) throw new Error('Page changed during snapshot. Retry.');

  // Clicks and fills take the numbers this snapshot covered, including lines a changes view left
  // out, and after a partial one also those the earlier snapshots of this document showed.
  const earlier = observations.get(pageId);
  const partial = Boolean(options.interactive || options.within);

  const nodes =
    partial && earlier && sameFrame(earlier.frame, latest)
      ? new Map([...earlier.nodes, ...handles])
      : handles;

  observations.set(pageId, { frame: latest, nodes, created: Date.now() });

  const previous = options.changes && page.view === view ? page.lines : undefined;

  page.lines = lines;
  page.view = view;

  return {
    output: [
      {
        type: 'text' as const,
        text: scrub(
          snapshotText(`page ${pageId} ${scrub(safeUrl(latest.url))}`, lines, truncated, previous),
        ),
      },
    ],
  };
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
      const result = parseReply(
        EvaluatedSchema,
        await cdp.send('Runtime.evaluate', {
          expression: PAINTED,
          contextId: await isolatedWorld(cdp, frameId),
          awaitPromise: true,
          returnByValue: true,
        }),
      );

      if (result.result.value === true) return;
    } catch (error) {
      // A navigation takes the document away mid-question; the next one asks its replacement.
      if (!(error instanceof CommandFailed)) throw error;
    }

    await Bun.sleep(100);
  }
};

const ScreenshotSchema = z.object({ data: z.catch(z.optional(z.string()), undefined) });

export const capture = async (cdp: Cdp, current: Frame) => {
  await painted(cdp, current.id);

  const shot = parseReply(
    ScreenshotSchema,
    await cdp.send('Page.captureScreenshot', { format: 'png' }),
  );

  if (shot.data === undefined) throw new Error('Chrome gave no screenshot.');

  return shot.data;
};

export const saveScreenshot = async (
  path: string,
  data: string,
  api: ToolExecutionApi,
  context: Context,
  rules: readonly SandboxRule[],
) => {
  const env = await conversationEnvironment({ api, context, rules });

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
  description: 'A screen from screen_list: a browser page or a device.',
});

export const nodeParameter = str({ minLength: 1, maxLength: 100 });

export const pageOf = (screen: string) => {
  const named = parseScreen(screen);

  if (named.kind === 'device') {
    throw new Error(
      'That screen is a device, and this tool works on browser pages. A device takes screen_screenshot, screen_click, screen_type, screen_swipe and screen_press.',
    );
  }

  return named.id;
};
