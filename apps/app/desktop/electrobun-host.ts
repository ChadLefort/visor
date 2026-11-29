import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { WindowLook } from '@visor/shared/appearance/window-look';
import type { ViewId } from '@visor/shared/views';
import { isApiPath } from '@visor/shared/web-shell';
import Electrobun, {
  ApplicationMenu,
  BrowserView,
  BrowserWindow,
  Session,
  Utils,
} from 'electrobun/main';
import * as z from 'zod/mini';

import { createEditorHost } from '../src/desktop/editor-host';
import { installedEditors, launchEditor } from '../src/desktop/editor-launch';
import { desktopEditorPreload } from '../src/desktop/editor-preload';
import type { DesktopHost } from '../src/desktop/host';
import { createDesktopInteractions } from '../src/desktop/interaction-host';
import {
  type DesktopBridgeTokens,
  desktopInteractionPreload,
  desktopMenuDelivery,
} from '../src/desktop/interaction-preload';
import { type DesktopFrameButtons, FRAME_BUTTONS } from '../src/desktop/interactions';
import {
  desktopMenu,
  type DesktopMenuAction,
  HOST_ACTIONS,
  menuAction,
  menuInstance,
  type MenuKeys,
} from '../src/desktop/menu';
import {
  classifyNavigation,
  launchNavigationRules,
  nativeNavigationRules,
} from '../src/desktop/navigation';
import { createPaneViews } from '../src/desktop/pane-views';
import {
  createDesktopSessionDelivery,
  desktopSessionPreload,
} from '../src/desktop/session-handoff';
import { webkitGtkPageScripts } from '../src/desktop/webkitgtk';
import { createMacPermissions } from './mac-permissions';
import { loadDesktopNotifications } from './notifications';
import type { StartupFailure } from './startup';
import { setWindowBlur } from './window-blur';
import { clearWindowBackground, fillWindowBackground } from './window-clear';
import { hideWritingToolsAffordance } from './writing-tools-affordance';

export const reportDesktopStartupFailure = async (failure: StartupFailure) => {
  const { response } = await Utils.showMessageBox({
    type: 'error',
    title: 'Visor',
    message: failure.message,
    detail: failure.detail,
    buttons: ['Quit'],
    defaultId: 0,
    cancelId: 0,
  });

  if (response === 0) {
    Utils.quit();
  }
};

const eventData = (event: unknown): Record<string, unknown> | undefined => {
  if (!event || typeof event !== 'object' || !('data' in event)) {
    return;
  }

  const data = event.data;

  return data && typeof data === 'object' ? Object.fromEntries(Object.entries(data)) : undefined;
};

type HostState = {
  /** The platform the window is made for, whose page scripts and window chrome differ. */
  platform: NodeJS.Platform;
  quit: () => void;
  menu: (action: DesktopMenuAction) => void;
  switchTo: (url: string) => void;
  /** The instances the window lists now, which its menu, links, rules and page all follow. */
  instances: WindowOptions['instances'];
  escape: () => void;
  toggle: () => void;
  travel: (direction: 'back' | 'forward') => void;
  stopBackend: (restart: boolean) => Promise<void>;
  confirmingStop: boolean;
  allowNativeClose: boolean;
  hide: () => void;
  reveal: () => void;
};

type WindowOptions = Parameters<DesktopHost['createWindow']>[0];

// The owner's keys for the menus and the views it offers, as the page in the window last sent them.
let menuKeys: MenuKeys = {};
let menuViews: ViewId[] | undefined;

const setVisorMenu = (instances?: WindowOptions['instances']) => {
  ApplicationMenu.setApplicationMenu(desktopMenu(instances, menuKeys, menuViews));
};

const STOP_PROMPTS = {
  stop: {
    message: 'Stop the shared backend?',
    detail:
      'This stops Visor for every connected window and browser. Ordinary Quit closes only this window and leaves the backend running.',
    button: 'Stop Backend',
  },
  restart: {
    message: 'Restart the shared backend?',
    detail:
      'Visor stops for every connected window and browser, then opens again on a backend that has read your saved settings. Running conversations carry on where they left off.',
    button: 'Restart Backend',
  },
} as const;

const confirmStopBackend = (state: HostState, restart = false) => {
  if (state.confirmingStop) return;

  const prompt = STOP_PROMPTS[restart ? 'restart' : 'stop'];

  state.confirmingStop = true;
  void Utils.showMessageBox({
    type: 'warning',
    title: 'Visor',
    message: prompt.message,
    detail: prompt.detail,
    buttons: ['Cancel', prompt.button],
    defaultId: 0,
    cancelId: 0,
  })
    .then(async ({ response }) => {
      if (response === 1) {
        await state.stopBackend(restart);
      }
    })
    .catch((error: unknown) => {
      console.error(
        'Visor could not confirm backend shutdown:',
        error instanceof Error ? error.message : error,
      );
    })
    .finally(() => {
      state.confirmingStop = false;
    });
};

const handleMenuAction = (state: HostState, action: unknown) => {
  if (action === HOST_ACTIONS.quit) {
    state.quit();
  }

  if (action === HOST_ACTIONS.close) {
    state.hide();
  }

  if (action === HOST_ACTIONS.stopBackend || action === HOST_ACTIONS.restartBackend) {
    confirmStopBackend(state, action === HOST_ACTIONS.restartBackend);
  }

  if (action === HOST_ACTIONS.fullscreen) {
    state.toggle();
  }

  if (action === HOST_ACTIONS.exitFullscreen) {
    state.escape();
  }

  if (action === HOST_ACTIONS.back || action === HOST_ACTIONS.forward) {
    state.travel(action === HOST_ACTIONS.back ? 'back' : 'forward');
  }

  const forPage = menuAction(action);

  if (forPage) state.menu(forPage);

  const instance = menuInstance(action, state.instances);

  if (instance) state.switchTo(instance.url);
};

const placeButtons = (window: HostWindow, spot: DesktopFrameButtons) => {
  const { x, y } = FRAME_BUTTONS[spot];

  window.setWindowButtonPosition(x, y);
};

const openVisorWindow = (
  { origin, instances }: WindowOptions,
  preload: string,
  platform: NodeJS.Platform,
) =>
  new BrowserWindow({
    title: 'Visor',
    // On macOS the page draws its own top edge, with the window buttons over its first row. Linux
    // keeps the system's title bar, with its buttons and a place to drag the window by.
    titleBarStyle: platform === 'darwin' ? 'hiddenInset' : 'default',
    renderer: 'native',
    url: null,
    preload,
    // The inline browser tag only exists in unsandboxed windows; this one loads only Visor's own pages.
    sandbox: false,
    frame: { width: 1440, height: 960 },
    allowedProtocols: { views: false, appData: false },
    // The launch page's own until the backend answers, when the window narrows them to the app's.
    navigationRules: launchNavigationRules(
      origin,
      instances.map((instance) => instance.url),
    ),
  });

type HostWindow = ReturnType<typeof openVisorWindow>;

type HostView = HostWindow['webview'];

// About as long as macOS takes to leave full screen.
const FULL_SCREEN_EXIT_MS = 800;

const revealWindow = (window: HostWindow) => {
  window.unminimize();
  window.show();
  window.activate();
};

const hideWindow = (window: HostWindow) => {
  // Hidden as it is, a full-screen window would leave its empty Space behind.
  if (window.isFullScreen()) {
    window.setFullScreen(false);
    setTimeout(() => window.hide(), FULL_SCREEN_EXIT_MS);

    return;
  }

  window.hide();
};

const interactionAdapter = (
  state: HostState,
  window: HostWindow,
  notifications: ReturnType<typeof loadDesktopNotifications>,
) => ({
  notify: notifications?.notify,
  requestPermission: notifications?.requestPermission,
  notificationPermission: notifications?.permission,
  ...(state.platform === 'darwin'
    ? { macPermission: createMacPermissions(notifications?.requestNetwork) }
    : {}),
  dismiss: notifications?.dismiss,
  activate: () => revealWindow(window),
  chooseFolder: async () => {
    const [folder] = await Utils.openFileDialog({
      startingFolder: '~/',
      canChooseFiles: false,
      canChooseDirectory: true,
      allowsMultipleSelection: false,
    });

    return folder || undefined;
  },
  restartBackend: (now: boolean) => {
    if (!now) return confirmStopBackend(state, true);

    void state.stopBackend(true).catch((error: unknown) => {
      console.error(
        'Visor could not restart its backend:',
        error instanceof Error ? error.message : error,
      );
    });
  },
  stopBackend: () => confirmStopBackend(state),
  setMenuKeys: (keys: MenuKeys) => {
    menuKeys = keys;
    setVisorMenu(state.instances);
  },
  setMenuViews: (views: ViewId[]) => {
    menuViews = views;
    setVisorMenu(state.instances);
  },
  clearBrowser: (partition: string) => Session.fromPartition(partition).clearStorageData('all'),
});

const once = (callback: (() => void) | undefined) => {
  let called = false;

  return () => {
    if (called) return;

    called = true;
    callback?.();
  };
};

const isOwnPage = (url: unknown, origin: string) => {
  try {
    return typeof url === 'string' && new URL(url).origin === origin;
  } catch {
    return false;
  }
};

type Listed = {
  instances: () => WindowOptions['instances'];
  preload: () => string;
  /** Whether the window's preload gives an origin's pages the bridge. */
  bridges: (url: string) => boolean;
};

// Only instances whose pages get the bridge, so the window never shows one without a way back.
const appRules = (origin: string, listed: Listed): string[] =>
  JSON.parse(
    nativeNavigationRules(
      origin,
      listed
        .instances()
        .map((instance) => instance.url)
        .filter(listed.bridges),
    ),
  );

const loadWithSession = (
  window: HostWindow,
  view: HostView,
  options: WindowOptions,
  {
    listed,
    navigated,
    platform,
  }: { listed: Listed; navigated: (url: unknown) => void; platform: NodeJS.Platform },
) => {
  const { origin, claimSession } = options;

  const deliver = createDesktopSessionDelivery({
    origin,
    claimSession,
    execute: (script) => {
      if (window.webview === view && !view.isRemoved) {
        view.executeJavascript(script);
      }
    },
  });

  const current = () => window.webview === view && !view.isRemoved;
  const pageLoaded = once(options.onPageLoaded);
  let appShown = false;
  const launchShown = once(options.onLaunchShown);

  // The launch page draws first; only the app's page gets the session.
  const loaded = (url: unknown) => {
    if (!current()) return;

    navigated(url);

    if (isOwnPage(url, origin)) {
      // See-through when the owner turns the page's opacity down; it draws opaque otherwise.
      if (!appShown) clearWindowBackground(window.ptr);

      appShown = true;
      pageLoaded();
      void deliver(url);
    } else launchShown();
  };

  // WebKitGTK blocks the injected page scripts (see webkitgtk.ts), so on Linux they run as each
  // page commits and the session goes once the native side says it has loaded.
  if (platform === 'linux') {
    view.on('did-commit-navigation', () => {
      if (current()) view.executeJavascript(webkitGtkPageScripts(view.id, listed.preload()));
    });
    view.on('did-navigate', (event) => loaded(eventData(event)?.detail));
  } else {
    view.on('dom-ready', (event) => loaded(eventData(event)?.detail));
  }

  view.loadHTML(options.launchPage);
  // The backend answers for the origin, so the window narrows its rules to the app's and loads it.
  options.opened.then(
    () => {
      if (!current()) return;

      view.setNavigationRules(appRules(origin, listed));
      view.loadURL(`${origin}/`);
    },
    () => {},
  );
};

// Closing the window keeps Visor running, like other Mac apps: notifications still arrive and the
// Dock icon brings it back. Quit Visor is what ends it. Linux has nothing to bring a hidden window
// back, so there closing it quits, and the backend carries on as it does after Quit Visor.
const guardNativeClose = (state: HostState, window: HostWindow) => {
  window.on('will-close', (event: unknown) => {
    if (state.allowNativeClose) {
      return;
    }

    if (event && typeof event === 'object' && 'response' in event) {
      event.response = { allow: false };
    }

    if (state.platform === 'darwin') hideWindow(window);
    else state.quit();
  });
};

const bridgeTokens = (): DesktopBridgeTokens => ({
  home: randomBytes(32).toString('hex'),
  switching: randomBytes(32).toString('hex'),
});

// There are no other windows, so another site opens in the browser and an instance's page loads
// here. Electrobun turns a ⌘-click on a link into a new-window event, and the page sends the rest.
// What the API serves, like an artifact or an upload, opens in the browser too: shown here, it would
// be the window's page, where the preloads run.
const linkOpener =
  (
    origin: string,
    { instances, bridges }: Listed,
    load: (url: string) => void,
    unbridged: (instance: WindowOptions['instances'][number]) => void,
  ) =>
  (url: unknown) => {
    if (typeof url !== 'string' || classifyNavigation(url, origin) === 'reject') return;

    const target = new URL(url);
    const instance = instances().find((listed) => listed.url === target.origin);

    if ((target.origin !== origin && !instance) || isApiPath(target.pathname)) {
      Utils.openExternal(url);

      return;
    }

    if (bridges(target.origin)) load(url);
    else if (instance) unbridged(instance);
  };

// Electrobun's will-navigate detail is JSON text, `{ "url": ..., "allowed": ... }`, and a page can
// forge it, so it only ever names an instance from the host's own list.
const BlockedNavigationSchema = z.object({ url: z.string(), allowed: z.literal(false) });

const blockedOrigin = (detail: unknown) => {
  if (typeof detail !== 'string') return undefined;

  try {
    const blocked = BlockedNavigationSchema.safeParse(JSON.parse(detail));

    return blocked.success ? new URL(blocked.data.url).origin : undefined;
  } catch {
    return undefined;
  }
};

// The rules stop a plain link to an instance the window doesn't bridge; the owner hears why.
const noticeBlocked = (
  view: HostView,
  { instances, bridges }: Listed,
  unbridged: (instance: WindowOptions['instances'][number]) => void,
) =>
  view.on('will-navigate', (event) => {
    const origin = blockedOrigin(eventData(event)?.detail);
    const instance = instances().find((listed) => listed.url === origin);

    if (instance && !bridges(instance.url)) unbridged(instance);
  });

// One notice at a time, however often the page or the menu asks.
const reopenNotice = () => {
  let showing = false;

  return (instance: WindowOptions['instances'][number]) => {
    if (showing) return;

    showing = true;
    void Utils.showMessageBox({
      type: 'info',
      title: 'Visor',
      message: `Quit and reopen Visor to open ${instance.name} in this window.`,
      detail: 'It joined after this window opened.',
      buttons: ['OK'],
      defaultId: 0,
      cancelId: 0,
    })
      .catch((error: unknown) => {
        console.error(
          'Visor could not show the reopen notice:',
          error instanceof Error ? error.message : error,
        );
      })
      .finally(() => {
        showing = false;
      });
  };
};

// A slider sends a look per step; the latest is saved once it settles.
const LOOK_SAVE_MS = 400;

// The window's look: the page draws the opacity, the window server blurs what's behind.
const windowLook = (window: HostWindow, { look, saveLook }: WindowOptions) => {
  let current = look;
  let saving: ReturnType<typeof setTimeout> | undefined;

  // Private API, so a window that's never blurred never calls it.
  if (current.blur > 0) setWindowBlur(window.ptr, current.blur);

  return {
    current: () => current,
    set: (next: WindowLook) => {
      if (next.blur !== current.blur) setWindowBlur(window.ptr, next.blur);

      current = next;
      clearTimeout(saving);
      saving = setTimeout(() => saveLook(current), LOOK_SAVE_MS);
    },
  };
};

const newWindowUrl = (event: unknown) => {
  const detail = eventData(event)?.detail;

  return detail && typeof detail === 'object' && 'url' in detail ? detail.url : undefined;
};

const watchPaneChecks = (
  window: HostWindow,
  view: HostView,
  { origin, paneSeen }: WindowOptions,
) => {
  const panes = createPaneViews({ home: origin, report: paneSeen, now: Date.now });

  const watch = (target: HostView) =>
    target.on('will-navigate', (event) => panes.navigating(target.id, eventData(event)?.detail));

  watch(view);

  const stop = BrowserView.on('created', (created) => {
    panes.created({ id: created.id, partition: created.partition });
    watch(created);
  });

  window.on('close', stop);
};

// The app's rules replace the launch page's once the backend answers, so new ones wait for that too.
const followInstances =
  (
    state: HostState,
    { origin, opened }: WindowOptions,
    listed: Listed,
    setRules: (rules: string[]) => void,
    interactions: ReturnType<typeof createDesktopInteractions>,
  ) =>
  (instances: WindowOptions['instances']) => {
    state.instances = instances;
    setVisorMenu(instances);
    void opened.then(
      () => setRules(appRules(origin, listed)),
      () => {},
    );
    interactions.instancesChanged();
  };

const createHostWindow = (state: HostState, options: WindowOptions) => {
  const { origin } = options;
  const tokens = bridgeTokens();
  let onNotificationClick = (_id: string) => {};
  const notifications = loadDesktopNotifications((id) => onNotificationClick(id));

  // The window's see-through look needs macOS's window server, and only macOS's window has no
  // title bar of its own.
  const capabilities = {
    notifications: Boolean(notifications),
    windowLook: state.platform === 'darwin',
    frame: state.platform === 'darwin',
  };

  const preload = (instances: WindowOptions['instances']) =>
    desktopSessionPreload(origin, options.launchShown) +
    desktopInteractionPreload(origin, tokens, capabilities, instances) +
    desktopEditorPreload(
      origin,
      tokens,
      instances.map((instance) => instance.url),
    );

  state.instances = options.instances;

  // macOS builds the window's preload once, from the list it opened with. Linux runs the page
  // scripts for the list it has now on each page (see loadWithSession).
  const bridged = () => (state.platform === 'linux' ? state.instances : options.instances);

  const listed: Listed = {
    instances: () => state.instances,
    preload: () => preload(state.instances),
    bridges: (url) => bridged().some((instance) => instance.url === url),
  };

  const window = openVisorWindow(options, preload(options.instances), state.platform);
  const view = window.webview;

  hideWritingToolsAffordance();

  const isOwnedView = () => window.webview === view && !view.isRemoved;

  const load = (url: string) => {
    if (isOwnedView()) view.loadURL(url);
  };

  const run = (script: string) => {
    if (isOwnedView()) view.executeJavascript(script);
  };

  placeButtons(window, 'heading');

  // The launch colour at once, before the web view has painted; the app's page clears it.
  fillWindowBackground(window.ptr, options.launchColors.background);

  const look = windowLook(window, options);

  const unbridged = reopenNotice();
  const openLink = linkOpener(origin, listed, load, unbridged);

  const interactions = createDesktopInteractions({
    origin,
    tokens,
    isOwnedView,
    execute: (script) => view.executeJavascript(script),
    instances: listed.instances,
    bridges: listed.bridges,
    adapter: {
      ...interactionAdapter(state, window, notifications),
      open: load,
      openExternal: openLink,
      unbridged,
      placeButtons: (spot) => placeButtons(window, spot),
      windowLook: look.current,
      setWindowLook: look.set,
      setLaunchColors: options.saveLaunchColors,
      paneHost: options.paneHost,
    },
  });

  onNotificationClick = interactions.clickNotification;
  state.hide = () => hideWindow(window);
  state.reveal = () => revealWindow(window);
  state.menu = (action) => run(desktopMenuDelivery(action));
  state.switchTo = interactions.switchTo;
  setVisorMenu(state.instances);
  // The page's own history, as a browser's Back and Forward would walk it.
  state.travel = (direction) => run(`history.${direction}()`);

  const hostMessageEvent = `host-message-${view.id}`;
  let editorPreferences = options.editorPreferences;

  const receiveEditor = createEditorHost({
    home: origin,
    origins: () => state.instances.map((instance) => instance.url),
    tokens,
    isOwnedView,
    execute: run,
    preferences: () => editorPreferences,
    installed: installedEditors,
    save: async (preferences) => {
      await options.saveEditorPreferences(preferences);
      editorPreferences = preferences;
    },
    open: (pageOrigin, target) =>
      launchEditor({
        origin: pageOrigin,
        home: origin,
        preferences: editorPreferences,
        target,
      }),
  });

  const receiveMessage = (event: unknown) => {
    const detail = eventData(event)?.detail;

    interactions.receive(detail);
    receiveEditor(detail);
  };

  const newWindowEvent = `new-window-open-${view.id}`;
  const openNewWindow = (event: unknown) => openLink(newWindowUrl(event));

  Electrobun.events.on(hostMessageEvent, receiveMessage);
  Electrobun.events.on(newWindowEvent, openNewWindow);
  watchPaneChecks(window, view, options);
  window.on('close', () => {
    notifications?.stop();
    interactions.clear();
    Electrobun.events.off(hostMessageEvent, receiveMessage);
    Electrobun.events.off(newWindowEvent, openNewWindow);
  });
  noticeBlocked(view, listed, unbridged);
  loadWithSession(window, view, options, {
    listed,
    navigated: interactions.navigated,
    platform: state.platform,
  });
  guardNativeClose(state, window);

  return {
    setFullScreen: (enabled: boolean) => window.setFullScreen(enabled),
    isFullScreen: () => window.isFullScreen(),
    setInstances: followInstances(
      state,
      options,
      listed,
      (rules) => {
        if (isOwnedView()) view.setNavigationRules(rules);
      },
      interactions,
    ),
  };
};

const quitNatively = (state: HostState) => {
  state.allowNativeClose = true;

  if (!Utils.quit()) {
    state.allowNativeClose = false;
    throw new Error('Native quit was cancelled.');
  }
};

// Gives up waiting after about 30 seconds, as under `electrobun dev`, whose parent stays.
const REOPEN_SCRIPT =
  'for _ in $(seq 150); do kill -0 "$1" 2>/dev/null || kill -0 "$2" 2>/dev/null || break; sleep 0.2; done; shift 2; exec "$@"';

// What opens the app again: the bundle on a Mac, the launcher beside the runtime on Linux.
const reopenCommand = () => {
  if (process.platform === 'darwin') {
    const bundle = /^(.+?\.app)\//.exec(process.execPath)?.[1];

    return bundle ? ['/usr/bin/open', bundle] : undefined;
  }

  const launcher = join(dirname(process.execPath), 'launcher');

  return existsSync(launcher) ? [launcher] : undefined;
};

// Opens the app again once this process and its launcher have exited. The new window starts a
// fresh backend, as any launch does when none is running.
const relaunch = () => {
  const command = reopenCommand();

  if (!command) return;

  spawn(
    '/bin/sh',
    ['-c', REOPEN_SCRIPT, 'sh', String(process.pid), String(process.ppid), ...command],
    {
      detached: true,
      stdio: 'ignore',
    },
  ).unref();
};

const reportShutdownFailure = () => {
  void Utils.showMessageBox({
    type: 'error',
    title: 'Visor',
    message: 'Visor could not stop safely.',
    detail:
      'The backend has retained ownership. This window will stay open. Resolve the shutdown failure before trying Stop Backend again. No process was forcibly stopped.',
    buttons: ['OK'],
    defaultId: 0,
    cancelId: 0,
  }).catch((error: unknown) => {
    console.error(
      'Visor could not display the shutdown error:',
      error instanceof Error ? error.message : error,
    );
  });
};

export const createElectrobunHost = (platform = process.platform): DesktopHost => {
  const state: HostState = {
    platform,
    quit: () => {},
    menu: (_action) => {},
    switchTo: (_url) => {},
    instances: [],
    escape: () => {},
    toggle: () => {},
    travel: (_direction) => {},
    stopBackend: async (_restart) => {},
    confirmingStop: false,
    allowNativeClose: false,
    hide: () => {},
    reveal: () => {},
  };

  setVisorMenu();
  // A click on the Dock icon, with the window closed or not.
  Electrobun.events.on('reopen', () => state.reveal());
  ApplicationMenu.on('application-menu-clicked', (event) => {
    handleMenuAction(state, eventData(event)?.action);
  });

  return {
    createWindow: (options) => createHostWindow(state, options),
    onBeforeQuit: (callback) => {
      Electrobun.events.on('before-quit', callback);
    },
    onQuit: (callback) => {
      state.quit = callback;
    },
    onStopBackend: (callback) => {
      state.stopBackend = callback;
    },
    onEscape: (callback) => {
      state.escape = callback;
    },
    onToggleFullScreen: (callback) => {
      state.toggle = callback;
    },
    openExternal: (url) => Utils.openExternal(url),
    quit: () => quitNatively(state),
    relaunch,
    reportShutdownFailure,
  };
};
