import { randomBytes } from 'node:crypto';

import { DEFAULT_WINDOW_LOOK } from '@visor/shared/appearance/window-look';
import type { EditorPreferences } from '@visor/shared/code/editor';
import Electrobun, { BrowserWindow, Screen, Utils } from 'electrobun/main';

import { createEditorHost } from '~/desktop/editor-host';
import { readEditorPreferences, writeEditorPreferences } from '~/desktop/editor-preferences';
import type { DesktopBridgeTokens } from '~/desktop/host-bridge';
import { createDesktopInteractions } from '~/desktop/interaction-host';
import type { LaunchColors } from '~/desktop/launch-colors-schema';
import { eventData, newWindowUrl } from '~/desktop/native-event';
import { linkTarget, nativeNavigationRules } from '~/desktop/navigation';
import { createDesktopSessionDelivery } from '~/desktop/session-handoff';

import type { Connection } from '../setup/flow';
import type { VisorInWsl } from '../wsl/connect';
import type { PaintCaption } from './caption';
import { createWslEditor } from './editor';
import { appPage } from './page';
import { placedOn } from './placement';
import { revealer } from './reveal';
import type { AppRequests } from './session';

type AppWindowOptions = {
  connection: Connection;
  requests: AppRequests;
  userData: string;
  launchColors: LaunchColors;
  paintCaption: PaintCaption;
  saveLaunchColors: (colors: LaunchColors) => void;
};

type Page = Awaited<ReturnType<typeof appPage>>;

type View = {
  load: (url: string) => void;
  execute: (script: string) => void;
  isOwned: () => boolean;
  reveal: () => void;
  paint: (colors: LaunchColors) => void;
};

const SHOWN_ANYWAY_MS = 15_000;

// oxlint-disable-next-line visor/comments -- WebView2 drops a load asked for while a cancelled one is still ending, and Electrobun lets the next one through only within 500 ms
const LOAD_AGAIN_MS = 200;

const nothing = () => {};

const originOf = (url: unknown) => (typeof url === 'string' ? URL.parse(url)?.origin : undefined);

const openWindow = ({ title, url, home, instances, preload }: Page) =>
  new BrowserWindow({
    title,
    titleBarStyle: 'default',
    renderer: 'native',
    url,
    preload,
    sandbox: false,
    hidden: true,
    frame: placedOn(Screen.getPrimaryDisplay(), { width: 1440, height: 960 }),
    allowedProtocols: { views: false, appData: false },
    navigationRules: nativeNavigationRules(
      home,
      instances.map((instance) => instance.url),
    ),
  });

type AppBrowserWindow = ReturnType<typeof openWindow>;

const openLink = (
  { home, instances }: Pick<Page, 'home' | 'instances'>,
  view: View,
  url: unknown,
) => {
  const target = linkTarget(url, home, instances);

  if (target?.opens === 'here') view.load(target.url);

  if (target?.opens === 'elsewhere') Utils.openExternal(target.url);
};

const pageInteractions = (
  { home, instances }: Page,
  tokens: DesktopBridgeTokens,
  view: View,
  { requests, saveLaunchColors }: AppWindowOptions,
) =>
  createDesktopInteractions({
    origin: home,
    tokens,
    isOwnedView: view.isOwned,
    execute: view.execute,
    instances: () => instances,
    adapter: {
      notify: ({ title, body }) => Utils.showNotification({ title, body }),
      requestPermission: async () => 'granted',
      notificationPermission: async () => 'granted',
      activate: view.reveal,
      open: view.load,
      openExternal: (url) => openLink({ home, instances }, view, url),
      restartBackend: requests.restart,
      stopBackend: requests.stop,
      setWorking: requests.working,
      setLaunchColors: (colors) => {
        view.paint(colors);
        saveLaunchColors(colors);
      },
      windowLook: () => DEFAULT_WINDOW_LOOK,
      setWindowLook: nothing,
      placeButtons: nothing,
      setMenuKeys: nothing,
      setMenuViews: nothing,
      clearBrowser: nothing,
      chooseFolder: async () => undefined,
      paneHost: async () => undefined,
    },
  });

type EditorOptions = {
  page: Page;
  visor: VisorInWsl;
  tokens: DesktopBridgeTokens;
  userData: string;
  preferences: EditorPreferences;
};

const wslEditorHost = (
  { page, visor, tokens, userData, preferences }: EditorOptions,
  view: View,
) => {
  const { home } = page;
  let current = preferences;

  return createEditorHost({
    home,
    origins: () => [home],
    tokens,
    isOwnedView: view.isOwned,
    execute: view.execute,
    preferences: () => current,
    save: async (next) => {
      await writeEditorPreferences(userData, next);
      current = next;
    },
    ...createWslEditor({ distro: visor.distro, home, openExternal: Utils.openExternal }),
  });
};

const viewOf = (window: AppBrowserWindow, paintCaption: PaintCaption): View => {
  const { webview } = window;
  const isOwned = () => !webview.isRemoved;

  return {
    isOwned,
    load: (url) => {
      if (isOwned()) webview.loadURL(url);
    },
    execute: (script) => {
      if (isOwned()) webview.executeJavascript(script);
    },
    reveal: revealer(window),
    paint: ({ sidebar, background, dim }) =>
      paintCaption(window, { bar: sidebar ?? background, text: dim }),
  };
};

// oxlint-disable-next-line visor/comments -- Electrobun never says that a page failed to load
/** Calls `show` when the page has loaded, or after a while without it. */
const firstLoad = (show: () => void) => {
  const waited = setTimeout(show, SHOWN_ANYWAY_MS);
  let loaded = false;

  return {
    loaded: () => {
      clearTimeout(waited);

      if (!loaded) show();

      loaded = true;
    },
    stop: () => clearTimeout(waited),
  };
};

const guardClose = (window: AppBrowserWindow, hides: boolean) => {
  let closing = false;

  Electrobun.events.on('before-quit', () => {
    closing = true;
  });
  window.on('will-close', (event) => {
    if (closing || !hides || !event || typeof event !== 'object' || !('response' in event)) return;

    event.response = { allow: false };
    window.hide();
  });

  return () => {
    closing = true;
    window.close();
  };
};

export const openAppWindow = async (options: AppWindowOptions) => {
  const { connection, userData, requests, launchColors, paintCaption } = options;
  const visor = connection.kind === 'wsl' ? connection.visor : undefined;
  const token = () => randomBytes(32).toString('hex');
  const tokens = { home: token(), switching: token() };
  const page = await appPage(connection, tokens);
  const preferences = await readEditorPreferences(userData, 'vscode');
  const window = openWindow(page);
  const view = viewOf(window, paintCaption);

  view.paint(launchColors);

  const interactions = pageInteractions(page, tokens, view, options);
  const editor = visor && wslEditorHost({ page, visor, tokens, userData, preferences }, view);

  const signIn =
    visor &&
    createDesktopSessionDelivery({
      origin: visor.origin,
      claimSession: visor.claimSession,
      execute: view.execute,
    });

  const first = firstLoad(() => {
    view.reveal();
    requests.shown();
  });

  const receive = (event: unknown) => {
    const detail = eventData(event)?.detail;

    interactions.receive(detail);
    editor?.(detail);
  };

  const messages = `host-message-${window.webview.id}`;
  const newWindows = `new-window-open-${window.webview.id}`;

  // oxlint-disable-next-line visor/comments -- Electrobun on Windows cancels any page load that starts while Ctrl is held, and reports it as this
  const openAgain = (event: unknown) =>
    setTimeout(() => openLink(page, view, newWindowUrl(event)), LOAD_AGAIN_MS);

  Electrobun.events.on(messages, receive);
  Electrobun.events.on(newWindows, openAgain);

  window.webview.on('dom-ready', (event) => {
    const url = eventData(event)?.detail;

    interactions.navigated(url);

    if (originOf(url) !== page.home) requests.working(undefined);

    void signIn?.(url);
    first.loaded();
  });

  window.on('close', () => {
    first.stop();
    Electrobun.events.off(messages, receive);
    Electrobun.events.off(newWindows, openAgain);
    requests.closed();
  });

  return { reveal: view.reveal, close: guardClose(window, visor !== undefined) };
};
