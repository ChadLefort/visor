import { generalTicket } from '@/web/local-tasks/test-fixtures';

import { sendFrameMessage } from './tabs';
import {
  desktopBrowserView,
  followDesktopSlot,
  openDesktopTab,
  placeDesktopBrowser,
  syncDesktopBrowsers,
  type ViewHandlers,
} from './views';
import { defineFakeWebview } from './webview.fixture';

type Fixture = {
  syncs: string[];
  place: () => void;
  view: () => string;
  made: () => number;
  closed: string[];
  /** Loads a page in a tab's view. */
  load: (tab: string, url: string) => void;
  /** Hands the pane what a view's page sent. */
  receive: (view: number, message: unknown) => void;
  /** Puts the view over a slot in a workspace like a conversation's, as the pane does. */
  follow: () => void;
  /** Opens a column beside the browser's, as the device panel does. */
  openColumn: () => void;
};

declare global {
  interface Window {
    browserViews: Fixture;
    /** The test's stand-ins for Electrobun's native side, when it bridges views to real pages. */
    visorLoad?: (view: number, url: string, preload: string) => Promise<void>;
    visorRun?: (view: number, js: string) => Promise<void>;
  }
}

const ids = new WeakMap<HTMLElement, number>();

let made = 0;

// Each view's page is a page of its own in the test, known by the view's id.
const idOf = (view: HTMLElement) => {
  const known = ids.get(view);

  if (known !== undefined) return known;

  made += 1;
  ids.set(view, made);

  return made;
};

const { syncs, FakeWebview } = defineFakeWebview({
  load: (view, url) => void window.visorLoad?.(idOf(view), url, view.getAttribute('preload') ?? ''),
  run: (view, js) => void window.visorRun?.(idOf(view), js),
});

const slot = Object.assign(document.createElement('div'), { id: 'slot' });

Object.assign(slot.style, {
  position: 'fixed',
  left: '300px',
  top: '40px',
  width: '400px',
  height: '500px',
});
document.body.append(slot);

// A conversation's workspace: the conversation, then the browser's column holding its slot.
const workspace = Object.assign(document.createElement('div'), { className: 'run-workspace' });

Object.assign(workspace.style, {
  position: 'fixed',
  left: '0px',
  top: '600px',
  width: '1000px',
  height: '100px',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 400px',
});
workspace.innerHTML =
  '<section></section><section><div id="pane-slot" style="height: 100%"></div></section>';
document.body.append(workspace);

const closed: string[] = [];

const tabs = [{ id: 'tab', url: 'https://example.test/', title: '' }];

const sync = () =>
  syncDesktopBrowsers(
    [{ ...generalTicket, browser: { id: 'tab', url: tabs[0]?.url ?? '', tabs } }],
    [],
    handlers,
    [],
    // Nothing is gone here.
    undefined,
    false,
  );

// Like tabs.ts with a backend that takes every tab: a page's new window opens a tab, and closing
// one drops it from the browser, which frees its view.
const handlers: ViewHandlers = {
  newWindow: (key, url, opener) => {
    const tab = openDesktopTab(key, 'tab', handlers, true, opener);

    tabs.push({ id: tab, url, title: '' });
    sync();
    desktopBrowserView(key, tab)?.loadURL(url);
  },
  close: (_key, tab) => {
    closed.push(tab);

    const index = tabs.findIndex((item) => item.id === tab);

    if (index !== -1) tabs.splice(index, 1);

    sync();
  },
  frameMessage: sendFrameMessage,
};

sync();

window.browserViews = {
  syncs,
  place: () => placeDesktopBrowser(generalTicket.key, slot, 'tab'),
  view: () => {
    const { left, top, width, height } =
      document.querySelector<HTMLElement>('electrobun-webview')?.style ?? {};

    return [left, top, width, height].join(' ');
  },
  made: () => document.querySelectorAll('electrobun-webview').length,
  closed,
  load: (tab, url) => desktopBrowserView(generalTicket.key, tab)?.loadURL(url),
  receive: (view, message) => {
    const element = [...document.querySelectorAll('electrobun-webview')].find(
      (candidate) => candidate instanceof FakeWebview && ids.get(candidate) === view,
    );

    if (element instanceof FakeWebview) element.receive(message);
  },
  follow: () => {
    const paneSlot = document.getElementById('pane-slot');

    if (paneSlot) followDesktopSlot(generalTicket.key, paneSlot, 'tab', workspace.children);
  },
  openColumn: () => {
    workspace.style.gridTemplateColumns = 'minmax(0, 1fr) 400px 300px';
    workspace.append(document.createElement('section'));
  },
};
document.body.dataset.ready = '';
