import { LOOPBACK_HOSTS } from '@visor/shared/network';
import * as z from 'zod/mini';

import { CommandFailed, ConnectionClosed, evaluate, NavigationFailed, parseReply } from './cdp';
import type { Cdp } from './cdp';
import { answerDialogs, answered } from './dialogs';
import { readWanted } from './elements';
import { aimAt, pointAt, pressAt, readKeys } from './input';
import type { Stroke } from './input';
import { openedPage, watchOpened } from './opened';
import { changesIn } from './outline';
import {
  browserWorld,
  frame,
  isolatedObject,
  locate,
  patiently,
  quoted,
  readPage,
  reasonOf,
  sameDocument,
  WAITING_BYTES,
  webUrl,
  withPage,
} from './page';
import type { PageFrame, Reading, Scope } from './page';
import { BrowserRefusal, refusalFor, refused } from './refusal';
import { firstSign, stepDone, WATCH_PAGE, watchLoading } from './settle';
import type { Acted, Loading } from './settle';
import { HOLDS_SECRET, insertText, pressKeys } from './typing';

const RESULTS = {
  click: 'clicked',
  hover: 'pointed at',
  press: 'pressed',
  choose: 'chose',
  fill: 'filled',
  credential: 'filled credential field',
  'login-username': 'filled username',
  'login-password': 'filled password',
  'login-code': 'filled one-time code',
  'new-password': 'filled new password',
} as const;

type Action = keyof typeof RESULTS;

// oxlint-disable-next-line visor/comments -- the page can change between any two calls
// The isolated-world function checks the live document in the same task as the mutation, and
// answers with one of REFUSALS' words, or with how the step goes on.
// File credentials only ever go to local pages, and vault logins only to their own sites.
const MUTATE = `function(action, value, expectedUrl, sites) {
  const local = ${JSON.stringify(LOOPBACK_HOSTS)}.includes(location.hostname) ||
    location.hostname.endsWith('.localhost');
  if (!this.isConnected) return 'detached';
  if (this.ownerDocument !== document || window !== window.top) return 'frame';
  if (location.href.split('#')[0] !== expectedUrl.split('#')[0]) return 'moved';
  if (!/^(https?|file):$/.test(location.protocol)) return 'scheme';
  if (action === 'credential' && !local) return 'not-local';
  const host = location.hostname.replace(/^www\\./, '');
  const vault = action.startsWith('login-') || action === 'new-password';
  if (vault && !((local || location.protocol === 'https:') &&
      sites.some(site => host === site || host.endsWith('.' + site)))) return 'wrong-site';
  if (action === 'hover') return 'ready';
  if (this.disabled || this.ariaDisabled === 'true' || this.matches?.(':disabled')) return 'disabled';
  const input = this instanceof HTMLInputElement;
  const type = input ? this.type.toLowerCase() : 'textarea';
  const select = this instanceof HTMLSelectElement;
  if (action === 'click' || action === 'script-click') {
    if (select) return 'dropdown';
    if (type === 'file') return 'file';
    if (action === 'click') return 'ready';
    this.click();
    return 'done';
  }
  if (action === 'press') {
    this.focus();
    const focused = this.getRootNode().activeElement;
    return focused && this.contains(focused) ? 'ready' : 'no-focus';
  }
  if (action === 'choose') {
    if (!select) return 'not-dropdown';
    const plain = (text) => text.replace(/\\s+/g, ' ').trim().toLowerCase();
    const open = [...this.options].filter((option) => !option.matches(':disabled'));
    const wanted = plain(value);
    const partly = open.filter((option) => plain(option.label).includes(wanted));
    const found = open.find((option) => plain(option.label) === wanted) ??
      open.find((option) => option.value === value) ??
      (wanted && partly.length === 1 ? partly[0] : undefined);
    if (!found) return { options: open.slice(0, 30).map((option) => option.label.slice(0, 1000)) };
    this.focus();
    if (found.selected && !this.multiple) return 'done';
    found.selected = true;
    this.dispatchEvent(new Event('input', {bubbles: true}));
    this.dispatchEvent(new Event('change', {bubbles: true}));
    return 'reacts';
  }
  if (this.readOnly) return 'read-only';
  if (this.isContentEditable && action === 'fill') {
    this.focus();
    const range = document.createRange();
    range.selectNodeContents(this);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return 'insert';
  }
  const area = this instanceof HTMLTextAreaElement;
  if (!input && !area) return 'not-field';
  const secret = ${HOLDS_SECRET}(this);
  if (action === 'fill' && secret) return 'secret';
  if ((action === 'login-password' || action === 'new-password') && type !== 'password') return 'not-password';
  if ((action === 'login-username' || action === 'login-code') && secret) return 'not-plain';
  if (type === 'file') return 'file';
  const written = ['number','date','time','datetime-local','month','week','color','range'].includes(type);
  if (!written && !['text','email','search','tel','url','password','textarea'].includes(type)) return 'input-type';
  this.focus();
  const before = this.value;
  const prototype = input ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
  setter.call(this, value);
  if (written && value !== '' && this.value !== value && Number(this.value || NaN) !== Number(value)) {
    setter.call(this, before);
    return 'value-format';
  }
  this.dispatchEvent(new Event('input', {bubbles: true}));
  this.dispatchEvent(new Event('change', {bubbles: true}));
  const searches = type === 'search' || ['searchbox','combobox'].includes(this.getAttribute('role') || '') ||
    this.getAttribute('aria-autocomplete') || this.getAttribute('aria-controls') || this.getAttribute('list');
  return searches ? 'reacts' : 'done';
}`;

const CalledSchema = z.object({
  exceptionDetails: z.optional(z.unknown()),
  result: z.optional(z.unknown()),
});

const AnswerSchema = z.object({
  value: z.union([z.string(), z.object({ options: z.array(z.string()) })]),
});

type Act = { action: Action; value: string; sites: string[]; strokes: Stroke[] };

const ask = async (
  cdp: Cdp,
  current: PageFrame,
  objectId: string,
  act: Pick<Act, 'value' | 'sites'> & { action: string },
) => {
  // oxlint-disable-next-line visor/comments -- Chrome can lose a page after it acted, so a failure here throws and is never tried again
  const called = parseReply(
    CalledSchema,
    await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: MUTATE,
      arguments: [act.action, act.value, current.url, act.sites].map((value) => ({ value })),
      returnByValue: true,
    }),
  );

  const answer = called.exceptionDetails ? undefined : AnswerSchema.safeParse(called.result);

  return answer?.data?.value;
};

const NAME_CHARS = 80;

type Step = {
  scope: Scope;
  cdp: Cdp;
  current: PageFrame;
  world: () => Promise<number>;
  objectId: string;
  act: Act;
};

// oxlint-disable-next-line visor/comments -- a skip link is off screen until it has focus
// What a press can't reach, like a skip link that shows only on focus, still answers its own click.
const press = async ({ scope, cdp, current, world, objectId, act }: Step) => {
  const aim = await aimAt(cdp, objectId, true);

  if ('x' in aim) {
    const pressed = await pressAt(cdp, world, aim);

    // oxlint-disable-next-line visor/comments -- a frame keeps its input from the page around it
    // Nothing on the page heard it, so it may have gone into a frame that slid in, and trying again could repeat it.
    if (pressed === 'unseen') {
      throw refused('covered', ' It may have gone into a frame there, so it wasn’t tried again.');
    }

    return pressed === 'landed' ? undefined : refused('covered');
  }

  if (aim.why === 'unseen') {
    const answer = await ask(cdp, current, objectId, { ...act, action: 'script-click' });

    return answer === 'done' ? undefined : refusalFor(answer);
  }

  const by = aim.by?.name || (aim.by && aim.by.role !== 'page') ? aim.by : undefined;

  return refused(
    aim.why,
    by
      ? ` It is covered by ${by.role}${by.name ? ` ${quoted(scope, by.name, NAME_CHARS)}` : ''}.`
      : '',
  );
};

const hover = async ({ cdp, objectId }: Step) => {
  const aim = await aimAt(cdp, objectId, false);

  if (!('x' in aim)) return refused(aim.why);

  await pointAt(cdp, aim);

  return undefined;
};

const withoutPicker = async <T>(cdp: Cdp, work: () => Promise<T>) => {
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true });

  try {
    return await work();
  } finally {
    // oxlint-disable-next-line visor/comments -- DevTools sessions are shared in the Mac app
    // The Mac app's pages share one session, which would otherwise keep the owner's own file pickers shut.
    await cdp.send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
  }
};

const carryOut = async (step: Step, answer: Awaited<ReturnType<typeof ask>>) => {
  const { scope, cdp, act } = step;

  if (answer === 'done' || answer === 'reacts') return undefined;

  if (typeof answer === 'object') {
    const options = answer.options.map((option) => quoted(scope, option, NAME_CHARS));

    return refused('no-option', ` It has ${options.join(', ')}.`);
  }

  if (answer === 'insert') return insertText(step, act.value);

  if (answer !== 'ready') return refusalFor(answer);

  if (act.action === 'hover') return hover(step);

  return withoutPicker(cdp, () =>
    act.action === 'press' ? pressKeys(step, act.strokes) : press(step),
  );
};

const labelOf = ({ role, name }: { role: string; name: string }) =>
  name ? `${role} ${JSON.stringify(name)}` : role;

const REPLY_LINES = { added: 30, removed: 10 };
const REPLY_CHARS = 3000;
const SMALL_PAGE = 1500;

const replyLines = (lines: readonly string[]) => {
  const text = lines.join('\n');

  return text.length > REPLY_CHARS
    ? `${text.slice(0, REPLY_CHARS)}\n... snapshot to see the rest`
    : text;
};

const whatHappened = (before: Reading, after: Reading) => {
  if (!sameDocument(before.current, after.current)) {
    const text = after.lines.join('\n');

    return `Now at ${after.header}${text.length <= SMALL_PAGE ? `\n${text}` : '. Snapshot to read it.'}`;
  }

  const changes = changesIn(before.lines, after.lines, REPLY_LINES);

  return changes.length ? replyLines(changes) : 'Nothing on the page changed.';
};

export type StepOptions = {
  sites?: string[];
  accept?: boolean;
  report?: boolean;
};

type Turn = { scope: Scope; pageId: string; cdp: Cdp; loading: Loading; act: Act };

type Start = () => Promise<Reading | undefined>;

const readied = async ({ cdp, loading }: Turn, world: () => Promise<number>) => {
  await evaluate(cdp.send, { expression: WATCH_PAGE, contextId: await world() });
  loading.running.clear();
};

const pressWithoutNode = async (
  turn: Turn,
  world: () => Promise<number>,
  before: Start | undefined,
) => {
  const { scope, cdp, act } = turn;

  await before?.();

  const current = await frame(cdp);

  await webUrl(current.url, scope.config);
  await readied(turn, world);

  const stopped = await withoutPicker(cdp, () => pressKeys({ cdp, current }, act.strokes));

  if (stopped) throw stopped;

  return { said: act.value, reacts: true };
};

const actOn = async (turn: Turn, node: string, before: Start | undefined) => {
  const { scope, pageId, cdp, act } = turn;
  let wanted = readWanted(node);

  return patiently(scope, async () => {
    const current = await frame(cdp);

    await webUrl(current.url, scope.config);

    const found = await locate(scope, pageId, cdp, current, {
      node,
      wanted,
      wholeName: act.action === 'click',
    });

    if (found instanceof BrowserRefusal) return found;

    const objectId = await isolatedObject(cdp, current.id, found.backend).catch(
      (error: unknown) => {
        if (error instanceof CommandFailed) return undefined;

        throw error;
      },
    );

    if (objectId === undefined) return refused('detached');

    const world = () => browserWorld(cdp, current.id);

    await before?.();
    await readied(turn, world);

    const answer = await ask(cdp, current, objectId, act);
    const stopped = await carryOut({ scope, cdp, current, world, objectId, act }, answer);

    if (stopped) {
      if (reasonOf(stopped) === 'detached' && found.name) {
        wanted = { role: found.role, name: found.name };
      }

      return stopped;
    }

    return { said: labelOf(found), reacts: answer === 'ready' || answer === 'reacts' };
  });
};

const REACTING = new Set<Action>(['click', 'press', 'choose']);

const said = ({ action, value }: Act, what: string) => {
  if (action === 'choose') return `chose ${JSON.stringify(value)} in ${what}`;

  if (action === 'press') {
    return what === value ? `pressed ${value}` : `pressed ${value} on ${what}`;
  }

  return `${RESULTS[action]} ${what}`;
};

const DIALOG_CHARS = 300;

const UNREAD = 'What it changed couldn’t be read. Take a screenshot to see it.';

const afterwards = async (
  { scope, pageId, cdp, loading, act }: Turn,
  reacts: boolean,
  before: Start | undefined,
) => {
  const world = async () => browserWorld(cdp, (await frame(cdp)).id);
  const changed = await stepDone(cdp, world, loading);

  const acted: Acted = {
    at: performance.now(),
    changed,
    reacts: reacts && (REACTING.has(act.action) || act.action === 'fill'),
  };

  scope.acted.set(pageId, acted);

  if (!before) return undefined;

  const start = await before();
  const after = await readPage(scope, pageId, cdp, { loading, acted });

  return start ? whatHappened(start, after) : UNREAD;
};

const unread = (error: unknown) => {
  if (error instanceof ConnectionClosed) return 'The page then closed.';

  if (error instanceof NavigationFailed) return 'The page it led to couldn’t load.';

  return error instanceof BrowserRefusal && reasonOf(error) === 'address'
    ? 'It led to an address the pane doesn’t open.'
    : UNREAD;
};

const onMac = async (cdp: Cdp, { id }: PageFrame) =>
  (await evaluate(cdp.send, {
    expression: `navigator.platform.startsWith('Mac')`,
    contextId: await browserWorld(cdp, id),
    returnByValue: true,
  })) === true;

const HURRIED: Omit<Acted, 'at'> = { changed: true, reacts: true };

export const mutate = async (
  scope: Scope,
  pageId: string,
  node: string | undefined,
  action: Action,
  value: string,
  signal: AbortSignal | undefined,
  { sites = [], accept = false, report = false }: StepOptions = {},
) =>
  withPage(
    scope.config,
    pageId,
    signal,
    async (cdp, opened, known) => {
      const strokes = action === 'press' ? readKeys(value, await onMac(cdp, opened)) : [];
      const act = { action, value, sites, strokes };
      const loading = await watchLoading(cdp);
      const asked = await answerDialogs(cdp, (type) => accept || type === 'alert');
      const world = async () => browserWorld(cdp, (await frame(cdp)).id);
      const opens = watchOpened(cdp);
      const turn = { scope, pageId, cdp, loading, act };
      const last = scope.acted.get(pageId);
      let read: Promise<Reading | undefined> | undefined;

      const before = report
        ? async () => (read ??= readPage(scope, pageId, cdp).catch(() => undefined))
        : undefined;

      if (last?.reacts && (await firstSign(cdp, world, loading, last))) {
        await stepDone(cdp, world, loading);
      }

      scope.acted.set(pageId, { at: performance.now(), ...HURRIED });

      const { said: what, reacts } = node
        ? await actOn(turn, node, before)
        : await pressWithoutNode(turn, world, before);

      const after = await afterwards(turn, reacts, before).catch((error: unknown) => {
        if (signal?.aborted) throw error;

        return unread(error);
      });

      const words = [
        said(act, what),
        ...asked.map((each) => answered(each, (text) => quoted(scope, text, DIALOG_CHARS))),
      ];

      const fresh = opens.any ? await openedPage(scope, known, signal) : undefined;

      return [
        [...words, ...(fresh === undefined ? [] : [fresh])].join('. '),
        ...(after === undefined ? [] : [after]),
      ].join('\n');
    },
    WAITING_BYTES,
  );
