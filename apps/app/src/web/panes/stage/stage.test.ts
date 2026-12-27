/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, spyOn } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router';

import {
  closeOtherTabs,
  duplicateTab,
  movePane,
  nameTab,
  newTab,
  showTab,
  stepTab,
} from '../tabs/tab-actions';
import { panesOf } from '../tabs/tab-state';
import { addressOf, inWorkspace, paneWindow } from '../window/pane-window';
import type { PageRouter } from '../window/pane-window';
import {
  cancel,
  change,
  close,
  closeTabs,
  dissolve,
  ended,
  enter,
  fill,
  focus,
  openBeside,
  openTerminal,
  reopen,
  split,
} from './actions';
import { pageHref } from './pane-router';

const LOAD_MS = 20;

const SHELL = { kind: 'terminal', shell: 'pane-1111111111111111', folder: '/fixture' } as const;

// oxlint-disable-next-line visor/test-sleeps -- a navigation that another pane takes never settles its promise, so nothing marks its end
const wait = (ms = 0) => Bun.sleep(ms);

const settled = () => wait(3 * LOAD_MS);

const state = () => paneWindow.getState();

const appRouter = (href: string) => {
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()();
  const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

  const page = (path: string, ms = 0) =>
    createRoute({ getParentRoute: () => workspace, path, loader: () => wait(ms) });

  const settings = createRoute({
    getParentRoute: () => root,
    path: '/settings',
    loader: () => wait(LOAD_MS),
  });

  // oxlint-disable-next-line visor/comments -- the app's route tree types don't fit a bare one
  return createRouter({
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: [href] }),
    routeTree: root.addChildren([
      settings,
      workspace.addChildren([
        page('/todos'),
        page('/jira'),
        page('/calendar'),
        page('/usage', LOAD_MS),
        page('/code'),
        page('/chat'),
        page('/chat/$key'),
        page('/work/$key'),
      ]),
    ]),
  }) as unknown as PageRouter;
};

const open = async (href: string, ...more: string[]) => {
  const app = appRouter(href);
  const shell = document.createElement('div');
  const area = document.createElement('div');

  // oxlint-disable-next-line typescript/no-misused-promises -- as TanStack's own provider subscribes it
  app.history.subscribe(app.load);
  await app.load();
  Object.defineProperty(shell, 'clientWidth', { value: 1600 });
  shell.append(area);
  document.body.append(shell);
  paneWindow.setState({ appRouter: app, area });

  for (const next of more) await app.navigate({ href: next });

  return app;
};

const ids = () => state().split?.order ?? [];

const routerOf = (id: string | undefined) => {
  const content = id === undefined ? undefined : state().split?.contents[id];

  return content?.kind === 'page' ? content.router : undefined;
};

// oxlint-disable-next-line visor/comments -- every pane in the order it opened, the page pane marked
const shown = () => {
  const now = state().split;

  if (!now) return state().appRouter?.state.location.href;

  return now.order
    .map((id) => {
      const text = routerOf(id)?.history.location.href ?? now.contents[id]?.kind;

      return now.page === id ? `[${text}]` : text;
    })
    .join(' | ');
};

const beside = async (first: string[], ...more: string[]) => {
  const [start = '/todos', ...rest] = first;
  const app = await open(start, ...rest);

  for (const href of more) await openBeside(href);

  return app;
};

const go = async (href: string) => {
  void (state().split?.router ?? state().appRouter)?.navigate({ href });
  await settled();
};

beforeEach(() => {
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => Response.json({ shells: [{ id: SHELL.shell }] }), fetch),
  );
});

afterEach(async () => {
  await dissolve();
  paneWindow.setState({ appRouter: undefined, area: undefined, home: 'a0000000' });
});

it('comes back from Settings to the same panes, by Back or by its own link', async () => {
  const app = await beside(['/chat/A-1'], '/todos');

  await go('/settings');
  expect(state().away).toBe(true);

  app.history.back();
  await settled();
  expect(state().away).toBe(false);
  expect(shown()).toBe('/chat/A-1 | [/todos]');

  await go('/settings');

  const waiting = state().split;

  await app.navigate({ href: waiting && addressOf(waiting) });
  await settled();
  expect(shown()).toBe('/chat/A-1 | [/todos]');
  expect(routerOf(ids()[1])?.history.length).toBe(1);
});

it('stays split when Settings is left before it has loaded', async () => {
  const app = await beside(['/chat/A-1'], '/todos');

  void go('/settings');
  app.history.back();
  await settled();

  expect(state().away).toBe(false);

  void go('/settings');
  await go('/calendar');

  expect(state().away).toBe(false);
  expect(shown()).toBe('/chat/A-1 | [/calendar]');

  await go('/jira');

  expect(shown()).toBe('/chat/A-1 | [/jira]');
  expect(app.history.location.href).toBe('/jira');
});

it('sends an address opened in Settings to the pane that has it, and Back stays there', async () => {
  const app = await beside(['/chat/X-1'], '/todos');

  await go('/settings');
  await app.navigate({ href: '/chat/X-1' });
  await settled();
  expect(shown()).toBe('[/chat/X-1] | /todos');

  await go('/calendar');
  app.history.back();
  await settled();

  expect(shown()).toBe('[/chat/X-1] | /todos');
});

it('walks back past the split in the pane that history belongs to', async () => {
  const app = await beside(['/chat/A-1', '/chat/B-1'], '/todos');

  app.history.back();
  await settled();

  expect(shown()).toBe('[/chat/A-1] | /todos');

  app.history.forward();
  await settled();

  expect(shown()).toBe('/chat/A-1 | [/todos]');
});

it('undoes the last page change in whichever pane it was', async () => {
  const app = await beside(['/chat/A-1'], '/todos');

  await go('/calendar');
  focus(ids()[0] ?? '');
  expect(app.history.location.href).toBe('/chat/A-1');

  app.history.back();
  await settled();

  expect(shown()).toBe('/chat/A-1 | [/todos]');
});

it('never shows one conversation in two panes', async () => {
  const app = await beside(['/todos'], '/chat/X-1');

  await go('/chat/Y-1');
  await openBeside('/chat/X-1');

  const left = ids()[1] ?? '';

  focus(left);
  routerOf(left)?.history.back();
  await settled();
  expect(shown()).toBe('/todos | /chat/Y-1 | [/chat/X-1]');

  focus(left);
  app.history.back();
  await settled();
  expect(shown()).toBe('/todos | /chat/Y-1 | [/chat/X-1]');

  await openBeside('/chat/Y-1');
  expect(shown()).toBe('/todos | [/chat/Y-1] | /chat/X-1');
});

it('gives Code its new file in the pane that has it', async () => {
  await beside(['/code?file=a.ts'], '/todos');
  await go('/code?file=b.ts');

  expect(shown()).toBe('[/code?file=b.ts] | /todos');
});

it('puts a closed pane back in its place, with its own history', async () => {
  await beside(['/chat/A-1'], '/todos');
  await go('/calendar');

  const before = state().split?.layout.root;

  close();
  close();
  await settled();
  expect(ids()).toEqual([]);

  await reopen();
  await settled();

  expect(shown()).toBe('/chat/A-1 | [/calendar]');
  expect(state().split?.layout.root).toEqual(before);

  routerOf(ids()[1])?.history.back();
  expect(shown()).toBe('/chat/A-1 | [/todos]');
});

it('forgets a closed pane whose conversation the single page already has', async () => {
  await beside(['/chat/X-1'], '/todos');
  close(ids()[0]);
  await settled();
  await go('/chat/X-1');

  await reopen();
  await settled();

  expect(shown()).toBe('/chat/X-1');
  expect(state().closed).toHaveLength(0);
});

it('draws a pane that was closed before its page had loaded', async () => {
  await beside(['/todos']);
  void openBeside('/usage');
  await wait(LOAD_MS / 4);
  close(ids()[1]);
  await settled();

  await reopen();
  await settled();

  expect(shown()).toBe('/todos | [/usage]');
});

it('puts back what the picker was opened over', async () => {
  await beside(['/chat/A-1'], '/todos');

  const before = state().split?.layout.root;

  await split('down');
  cancel(ids()[2] ?? '');

  expect(shown()).toBe('/chat/A-1 | [/todos]');
  expect(state().split?.layout.root).toEqual(before);

  change();
  cancel(ids()[1] ?? '');
  expect(shown()).toBe('/chat/A-1 | [/todos]');
});

it('keeps a page that a terminal takes the place of', async () => {
  await beside(['/chat/A-1'], '/jira');
  change();
  await fill(ids()[1] ?? '', SHELL);
  expect(shown()).toBe('[/chat/A-1] | terminal');

  await reopen();
  await settled();

  expect(shown()).toBe('/chat/A-1 | terminal | [/jira]');
});

it('reopens a closed terminal where another pane shows it by now', async () => {
  await beside(['/chat/A-1'], '/jira');
  change();
  await fill(ids()[1] ?? '', SHELL);
  close(ids()[1]);
  await split('right');
  await fill(ids()[1] ?? '', SHELL);
  focus(ids()[0] ?? '');

  await reopen();

  expect(shown()).toBe('[/chat/A-1] | terminal');
  expect(state().split?.layout.focused).toBe(ids()[1]);
});

it('opens a page beside a lone terminal rather than in its place', async () => {
  const app = await beside(['/chat/A-1']);

  await split('right');
  await fill(ids()[1] ?? '', SHELL);
  close(ids()[0]);
  expect(shown()).toBe('terminal');

  await go('/jira');

  expect(shown()).toBe('terminal | [/jira]');
  expect(app.history.location.href).toBe('/jira');

  close(ids()[0]);
  await settled();

  expect(ids()).toEqual([]);
  expect(app.state.location.href).toBe('/jira');
});

it('keeps a page change made while the window goes back to one pane', async () => {
  const app = await beside(['/usage'], '/todos');

  close(ids()[1]);
  void go('/calendar');
  await settled();

  expect(ids()).toEqual([]);
  expect(app.state.location.href).toBe('/calendar');

  app.history.back();
  await settled();
  expect(app.state.location.href).toBe('/usage');
});

it('keeps a page change made while the window splits', async () => {
  const app = await open('/todos');
  const splitting = split('right');

  await wait();
  void app.navigate({ href: '/calendar' });
  await splitting;
  await settled();

  expect(shown()).toBe('[/calendar] | empty');
});

it('follows a page that navigates late with the router it had before', async () => {
  const app = await beside(['/chat'], '/todos');

  void app.navigate({ href: '/chat/N-1' });
  await settled();
  expect(shown()).toBe('[/chat/N-1] | /todos');
  expect(app.history.location.href).toBe('/chat/N-1');

  const router = routerOf(ids()[0]);

  close(ids()[1]);
  await settled();
  void router?.navigate({ href: '/chat/N-2' });
  await settled();

  expect(shown()).toBe('/chat/N-2');
});

it('fills the pane that is waiting, also while its page loads or for the page beside it', async () => {
  await beside(['/todos']);
  await split('right');
  await go('/todos');
  expect(shown()).toBe('/todos | [/todos]');

  await split('down');
  void go('/usage');
  await wait(LOAD_MS / 4);
  void go('/calendar');
  await settled();
  expect(shown()).toBe('/todos | /todos | [/calendar]');
});

it('goes to the pane of a conversation picked for a waiting one', async () => {
  await beside(['/chat/A-1'], '/todos');

  for (const key of ['/chat/A-1', '/todos']) {
    await split('down');
    await go(key);
    expect(ids()).toHaveLength(key === '/todos' ? 3 : 2);
  }

  expect(shown()).toBe('/chat/A-1 | /todos | [/todos]');
});

it('does nothing when a pane has nothing to go back to', async () => {
  const app = await beside(['/todos'], '/jira');
  const before = app.history.length;

  routerOf(ids()[1])?.history.back();
  await settled();

  expect(app.history.length).toBe(before);
  expect(shown()).toBe('/todos | [/jira]');
});

it('focuses the pane around a part with a data-pane of its own', async () => {
  await beside(['/chat/A-1'], '/code');

  const [first = '', second = ''] = ids();
  const { area } = state();

  if (!area) throw new Error('No area.');

  area.className = 'panes';
  area.innerHTML = `<div data-pane="${first}"></div><div data-pane="${second}"><div data-pane="first"><p></p></div></div>`;
  focus(first);

  const line = area.querySelector('p');

  if (line) enter(line);

  expect(state().split?.layout.focused).toBe(second);
});

// oxlint-disable-next-line visor/comments -- every tab's panes, the tab shown marked
const tabs = () => {
  const now = state().split;

  return now?.tabs
    .map((tab) => {
      const text = panesOf(tab)
        .map((id) => routerOf(id)?.history.location.href ?? now.contents[id]?.kind)
        .join(' + ');

      return tab.id === now.tab ? `[${text}]` : text;
    })
    .join(' | ');
};

const tabAt = (at: number) => state().split?.tabs[at]?.id ?? '';

it('undoes the last page change in whichever tab it was, and shows a chat’s own tab', async () => {
  const app = await open('/chat/A-1');

  await newTab();
  expect(tabs()).toBe('/chat/A-1 | [empty]');

  await go('/todos');
  expect(tabs()).toBe('/chat/A-1 | [/todos]');
  expect(app.history.location.href).toBe('/todos');

  await go('/jira');
  showTab(tabAt(0));
  expect(app.history.location.href).toBe('/chat/A-1');

  app.history.back();
  await settled();
  expect(tabs()).toBe('/chat/A-1 | [/todos]');

  await newTab();
  await go('/chat/A-1');
  expect(tabs()).toBe('[/chat/A-1] | /todos');
});

it('goes back from a cancelled new tab to the one it was opened from', async () => {
  await beside(['/chat/A-1']);

  for (const href of ['/todos', '/jira']) {
    await newTab();
    await go(href);
  }

  showTab(tabAt(0));
  await newTab();
  cancel(state().split?.layout.focused ?? '');

  expect(tabs()).toBe('[/chat/A-1] | /todos | /jira');
});

it('is one page again once the last other tab closes, and reopens that tab whole', async () => {
  const app = await beside(['/todos']);

  await newTab();
  await go('/chat/A-1');
  await openBeside('/calendar');
  nameTab(tabAt(1), 'Plans');
  closeTabs([tabAt(1)]);
  await settled();

  expect(ids()).toEqual([]);
  expect(app.state.location.href).toBe('/todos');

  await reopen();
  await settled();

  expect(tabs()).toBe('/todos | [/chat/A-1 + /calendar]');
  expect(state().split?.tabs[1]?.name).toBe('Plans');
});

it('closes a tab with its last pane, and steps around the rest', async () => {
  await beside(['/todos']);
  await newTab();
  await go('/jira');
  await newTab();
  await go('/calendar');

  stepTab(1);
  expect(tabs()).toBe('[/todos] | /jira | /calendar');
  stepTab(-1);
  expect(tabs()).toBe('/todos | /jira | [/calendar]');

  close();
  expect(tabs()).toBe('/todos | [/jira]');
});

it('moves a pane to a tab of its own and back beside another', async () => {
  await beside(['/chat/A-1'], '/todos');

  const [first = '', second = ''] = ids();

  movePane(second);
  expect(tabs()).toBe('/chat/A-1 | [/todos]');

  movePane(first, tabAt(1));
  expect(tabs()).toBe('[/todos + /chat/A-1]');
  expect(ids()).toEqual([first, second]);
});

it('copies a tab, leaving a pane to pick for the chat that is open already', async () => {
  await beside(['/chat/A-1'], '/todos');
  await duplicateTab(tabAt(0));
  await settled();

  expect(tabs()).toBe('/chat/A-1 + /todos | [empty + /todos]');

  closeOtherTabs(tabAt(1));
  expect(tabs()).toBe('[empty + /todos]');
});

it('ends a terminal in a tab behind without leaving the one shown', async () => {
  await beside(['/todos']);
  await newTab();
  await fill(ids()[1] ?? '', SHELL);
  await newTab();
  await go('/jira');

  ended(ids()[1] ?? '');

  expect(tabs()).toBe('/todos | [/jira]');
});

it('comes back from Settings to a tab without a page as it was left', async () => {
  const app = await beside(['/todos']);

  await newTab();
  await go('/settings');
  app.history.back();
  await settled();
  expect(tabs()).toBe('/todos | [empty]');

  await fill(ids()[1] ?? '', SHELL);
  await go('/settings');

  const waiting = state().split;

  await app.navigate({ href: waiting && addressOf(waiting) });
  await settled();
  expect(tabs()).toBe('/todos | [terminal]');

  await go('/settings');
  await app.navigate({ href: '/jira' });
  await settled();
  expect(tabs()).toBe('/todos | [terminal + /jira]');
});

it('opens a chat that starts late in the pane it was written in', async () => {
  await beside(['/todos'], '/chat');

  const router = routerOf(ids()[1]);

  await newTab();
  void router?.navigate({ href: '/chat/N-1', state: { fromPage: true } });
  await settled();

  expect(tabs()).toBe('/todos + /chat/N-1 | [empty]');
});

it('goes back past a closed tab without touching the other ones', async () => {
  const app = await beside(['/todos']);

  for (const href of ['/calendar', '/usage']) {
    await newTab();
    await go(href);
    await go('/chat');
  }

  closeTabs([tabAt(1)]);
  app.history.go(-2);
  await settled();

  expect(tabs()).toBe('/todos | [/calendar]');
});

it('reopens closed tabs in the order they had, also when pressed twice at once', async () => {
  await beside(['/usage']);

  for (const href of ['/todos', '/calendar', '/jira']) {
    await newTab();
    await go(href);
  }

  closeOtherTabs(tabAt(0));
  await settled();
  expect(ids()).toEqual([]);

  await Promise.all([reopen(), reopen(), reopen()]);
  await settled();

  expect(
    state().split?.tabs.map(({ layout }) => routerOf(layout.focused)?.history.location.href),
  ).toEqual(['/usage', '/todos', '/calendar', '/jira']);
});

it('stays in the tab just opened while the window goes back to one pane', async () => {
  await beside(['/usage'], '/todos');

  close(ids()[1]);
  await newTab();
  await settled();

  expect(tabs()).toBe('/usage | [empty]');
});

it('starts one shell for a terminal asked for twice', async () => {
  await beside(['/todos'], '/jira');
  await split('down');

  const id = state().split?.layout.focused ?? '';

  const started = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => Response.json({ id: SHELL.shell, folder: SHELL.folder }), fetch),
  );

  started.mockClear();
  await Promise.all([openTerminal(id), openTerminal(id)]);

  expect(started).toHaveBeenCalledTimes(1);
  expect(shown()).toBe('/todos | [/jira] | terminal');
});

it('keeps Code where it is when asked for Code alone', async () => {
  await beside(['/code?file=a.ts&git=changes'], '/todos');
  await go('/code');

  expect(shown()).toBe('[/code?file=a.ts&git=changes] | /todos');
});

it('writes the docked terminal into the window address only', () => {
  const router = { history: { location: { href: '/work/A-1?project=%2Fcode%20x#end' } } };

  // oxlint-disable-next-line visor/comments -- addressOf reads only these two
  const at = (dock?: 'open' | 'full') =>
    addressOf({ router, dock } as unknown as Parameters<typeof addressOf>[0]);

  const cases = [
    ['/todos?terminal=open', '/todos'],
    ['/chat/A-1?zen=true&project=%2Fa%20b&terminal=full#x', '/chat/A-1?project=%2Fa%20b#x'],
    ['/code?folder=/a?b', '/code?folder=/a?b'],
    ['/todos?terminals=1', '/todos?terminals=1'],
  ];

  expect(cases.map(([href = '']) => pageHref(href))).toEqual(cases.map(([, page = '']) => page));
  expect(at()).toBe('/work/A-1?project=%2Fcode%20x#end');
  expect(at('open')).toBe('/work/A-1?project=%2Fcode%20x&terminal=open#end');
  expect(pageHref(at('full'))).toBe(at());
});

it('asks the routes which pages a pane can hold', async () => {
  const app = await open('/todos');

  const held = [
    '/todos',
    '/chat/A-1?x=1',
    '/work/A-1#end',
    '/settings',
    '/settings?x=/todos',
    '/no',
  ];

  expect(held.filter((href) => inWorkspace(app, href))).toEqual(held.slice(0, 3));
});
