import { type LaunchColors, LaunchColorsSchema } from '@visor/shared/appearance/launch-colors';
import { type WindowLook, WindowLookSchema } from '@visor/shared/appearance/window-look';
import { BrowserPartitionSchema } from '@visor/shared/browser-partition';
import { isLinkedSignInPage } from '@visor/shared/link';
import type { ViewId } from '@visor/shared/views';
import { isItemPage, settingsPage } from '@visor/shared/web-shell';
import * as z from 'zod';

import {
  type DesktopBridgeTokens,
  desktopInstancesDelivery,
  desktopInteractionDelivery,
  desktopLookDelivery,
} from './interaction-preload';
import {
  type DesktopFrameButtons,
  type DesktopInstance,
  type DesktopNavigationTarget,
  type DesktopNotificationPermission,
  DesktopNotificationSchema,
  FolderRequestSchema,
  FrameButtonsSchema,
  PaneHostRequestSchema,
} from './interactions';
import { type MacPermissionAction, MacPermissionRequestSchema } from './mac-permissions';
import { type MenuKeys, MenuKeysSchema, MenuViewsSchema } from './menu';
import { classifyNavigation } from './navigation';

type NativeInteractionAdapter = {
  notify?: (notification: { id: string; title: string; body: string }) => void;
  activate: () => void;
  requestPermission?: () => Promise<DesktopNotificationPermission>;
  notificationPermission?: () => Promise<DesktopNotificationPermission>;
  macPermission?: (action: MacPermissionAction) => Promise<void>;
  dismiss?: (id: string) => void;
  /** Loads a page, like another instance's home, in the window. */
  open?: (url: string) => void;
  /** Opens a link to another site in the default browser. */
  openExternal?: (url: string) => void;
  /** Tells the owner the window can't show a listed instance whose page it doesn't bridge. */
  unbridged?: (instance: DesktopInstance) => void;
  placeButtons?: (spot: DesktopFrameButtons) => void;
  setMenuKeys?: (keys: MenuKeys) => void;
  /** Sets the views the Go menu lists. */
  setMenuViews?: (views: ViewId[]) => void;
  /** Restarts the backend, asking the owner first unless `now`. */
  restartBackend?: (now: boolean) => void;
  /** Asks the owner whether to stop the backend, and does. */
  stopBackend?: () => void;
  windowLook?: () => WindowLook;
  /** Applies a new look to the window and saves it. */
  setWindowLook?: (look: WindowLook) => void;
  setLaunchColors?: (colors: LaunchColors) => void;
  /** Clears a browser pane's partition: its cookies and storage. */
  clearBrowser?: (partition: string) => void;
  /** The system's folder dialog: the folder the owner picked, or nothing. */
  chooseFolder?: () => Promise<string | undefined>;
  paneHost?: () => Promise<string | undefined>;
};

type InteractionOptions = {
  origin: string;
  tokens: DesktopBridgeTokens;
  adapter: NativeInteractionAdapter;
  execute: (script: string) => void;
  isOwnedView: () => boolean;
  /** The instances the window switches to, as it lists them now. */
  instances?: () => readonly DesktopInstance[];
  /** Whether the window's preload gives an origin's pages the bridge, as only the host decides. */
  bridges?: (origin: string) => boolean;
};

type InteractionContext = {
  adapter: NativeInteractionAdapter;
  /** What each notification still on screen opens. */
  tickets: Map<string, DesktopNavigationTarget>;
  deliver: (message: unknown) => void;
  deliverTo: (origin: string, message: unknown) => void;
  /** Tells the page the window shows, whichever instance it is, how see-through to draw. */
  deliverLook: (look: WindowLook) => void;
  /** Tells that page the instances the window lists now. */
  deliverInstances: () => void;
  instances: () => readonly DesktopInstance[];
  bridges: (origin: string) => boolean;
  /** The instance the window shows; only this Mac's own, at home, takes this Mac's messages. */
  view: { shown: string; home: string };
};

// The page names an instance by its address, with the page to open there when it has one.
const SwitchSchema = z.union([
  z.string().transform((url) => ({ url, page: undefined })),
  z.object({ url: z.string(), page: z.string().optional() }),
]);

// Opens one of the owner's instances in the window; anything else the page names is ignored.
const switchInstance = (
  {
    adapter,
    instances,
    bridges,
    view,
  }: Pick<InteractionContext, 'adapter' | 'instances' | 'bridges' | 'view'>,
  payload: unknown,
) => {
  const target = SwitchSchema.safeParse(payload);

  if (!target.success) return;

  const { url, page = '' } = target.data;
  const instance = instances().find((listed) => listed.url === url);

  if (!instance) return;

  // Its page would load with no bridge, so no switcher back and no room for the window's buttons.
  if (!bridges(url)) {
    adapter.unbridged?.(instance);

    return;
  }

  const opens = isLinkedSignInPage(page) || isItemPage(page) ? page : (settingsPage(page) ?? '/');

  adapter.open?.(`${url}${opens}`);
  view.shown = url;
};

// Saves a new see-through look and tells the page, taking only its opacity and blur.
const applyLook = (
  adapter: InteractionContext['adapter'],
  deliverLook: InteractionContext['deliverLook'],
  payload: unknown,
) => {
  if (!z.validate(WindowLookSchema, payload) || !adapter.setWindowLook) return;

  const look = { opacity: payload.opacity, blur: payload.blur };

  adapter.setWindowLook(look);
  deliverLook(look);
};

const handleNotification = (
  { adapter, tickets, deliver }: Pick<InteractionContext, 'adapter' | 'tickets' | 'deliver'>,
  kind: 'permission' | 'permission-status' | 'notify' | 'dismiss',
  payload: unknown,
) => {
  switch (kind) {
    case 'permission':
    case 'permission-status': {
      const read =
        kind === 'permission' ? adapter.requestPermission : adapter.notificationPermission;

      void (read?.() ?? Promise.resolve('unavailable'))
        .catch(() => 'unavailable')
        .then((permission) => deliver({ kind, permission }));

      return;
    }

    case 'notify':
      if (!z.validate(DesktopNotificationSchema, payload) || !adapter.notify) return;

      tickets.set(payload.id, payload.target);
      adapter.notify({ id: payload.id, title: payload.title, body: payload.body });

      return;
    case 'dismiss':
      if (typeof payload !== 'string' || !tickets.delete(payload)) return;

      adapter.dismiss?.(payload);
  }
};

const openMacPermission = (
  adapter: InteractionContext['adapter'],
  deliver: InteractionContext['deliver'],
  payload: unknown,
) => {
  if (!z.validate(MacPermissionRequestSchema, payload)) return;

  const action =
    adapter.macPermission?.(payload) ??
    Promise.reject(new Error('Open the installed Mac app to manage permissions.'));

  void action.then(
    () => deliver({ kind: 'mac-permission', id: payload.id }),
    () =>
      deliver({
        kind: 'mac-permission',
        id: payload.id,
        error:
          'Could not open the macOS permission action. Reopen the installed Visor app and try again.',
      }),
  );
};

// The page waits on its own id, so each dialog's answer reaches the request that opened it.
const chooseFolder = (
  adapter: InteractionContext['adapter'],
  deliver: InteractionContext['deliver'],
  payload: unknown,
) => {
  if (!z.validate(FolderRequestSchema, payload)) return;

  void (adapter.chooseFolder?.() ?? Promise.resolve(undefined))
    .catch(() => undefined)
    .then((path) => deliver({ kind: 'choose-folder', id: payload.id, ...(path ? { path } : {}) }));
};

const answerPaneHost = (
  { adapter, deliverTo, instances, view }: InteractionContext,
  payload: unknown,
) => {
  if (!z.validate(PaneHostRequestSchema, payload)) return;

  const { id, origin } = payload;

  if (origin === view.home || !instances().some((instance) => instance.url === origin)) return;

  void (adapter.paneHost?.() ?? Promise.resolve(undefined))
    .catch(() => undefined)
    .then((address) =>
      deliverTo(origin, { kind: 'pane-host', id, ...(address ? { address } : {}) }),
    );
};

const handleInteraction = (context: InteractionContext, kind: unknown, payload: unknown) => {
  const { adapter, tickets, deliver, deliverLook, instances, bridges, view } = context;

  switch (kind) {
    case 'switch':
      switchInstance({ adapter, instances, bridges, view }, payload);

      return;
    case 'instances-request':
      context.deliverInstances();

      return;
    case 'permission':
    case 'permission-status':
    case 'notify':
    case 'dismiss':
      handleNotification({ adapter, tickets, deliver }, kind, payload);

      return;
    case 'buttons':
      if (z.validate(FrameButtonsSchema, payload)) adapter.placeButtons?.(payload);

      return;
    case 'menu-keys':
      if (z.validate(MenuKeysSchema, payload)) adapter.setMenuKeys?.(payload);

      return;
    case 'menu-views':
      if (z.validate(MenuViewsSchema, payload)) adapter.setMenuViews?.(payload);

      return;
    case 'clear-browser':
      if (z.validate(BrowserPartitionSchema, payload)) adapter.clearBrowser?.(payload);

      return;
    case 'look-request':
      if (adapter.windowLook) deliverLook(adapter.windowLook());

      return;
    case 'look':
      applyLook(adapter, deliverLook, payload);

      return;
    case 'launch-colors':
      if (z.validate(LaunchColorsSchema, payload))
        adapter.setLaunchColors?.({ background: payload.background, accent: payload.accent });

      return;
    case 'restart':
      adapter.restartBackend?.(payload === 'now');

      return;
    case 'stop':
      adapter.stopBackend?.();

      return;
    case 'mac-permission':
      openMacPermission(adapter, deliver, payload);

      return;
    case 'choose-folder':
      chooseFolder(adapter, deliver, payload);

      return;
    case 'pane-host':
      answerPaneHost(context, payload);

      return;
    case 'external':
      // Only plain http(s) links to other sites, whatever the page sends.
      if (classifyNavigation(payload, view.home) === 'external')
        adapter.openExternal?.(String(payload));
  }
};

const allowedRequest = (detail: unknown, tokens: DesktopBridgeTokens) => {
  if (!detail || typeof detail !== 'object' || !('token' in detail) || !('kind' in detail)) {
    return undefined;
  }

  const home = detail.token === tokens.home;

  const switching =
    detail.token === tokens.switching &&
    [
      'switch',
      'instances-request',
      'buttons',
      'menu-keys',
      'menu-views',
      'look-request',
      'external',
      'clear-browser',
      'pane-host',
    ].includes(String(detail.kind));

  if (!home && !switching) return undefined;

  return { kind: detail.kind, payload: 'payload' in detail ? detail.payload : undefined };
};

const originOf = (url: unknown) => {
  try {
    return new URL(String(url)).origin;
  } catch {
    return undefined;
  }
};

const homePage = (home: string, target: DesktopNavigationTarget) =>
  'ticket' in target
    ? `${home}/?open=${encodeURIComponent(target.ticket)}`
    : `${home}${target.path}`;

export const createDesktopInteractions = (options: InteractionOptions) => {
  const { adapter } = options;
  const tickets = new Map<string, DesktopNavigationTarget>();
  const home = new URL(options.origin).origin;
  const view = { shown: home, home };
  const instances = options.instances ?? (() => []);
  const bridges = options.bridges ?? (() => true);

  const deliverTo = (origin: string, message: unknown) => {
    if (options.isOwnedView()) options.execute(desktopInteractionDelivery(origin, message));
  };

  const deliver = (message: unknown) => deliverTo(view.home, message);

  const deliverLook = (look: WindowLook) => {
    if (options.isOwnedView()) options.execute(desktopLookDelivery(look));
  };

  const deliverInstances = () => {
    if (options.isOwnedView()) options.execute(desktopInstancesDelivery(instances()));
  };

  const context = {
    adapter,
    tickets,
    deliver,
    deliverTo,
    deliverLook,
    deliverInstances,
    instances,
    bridges,
    view,
  };

  return {
    receive: (detail: unknown) => {
      const request = options.isOwnedView() ? allowedRequest(detail, options.tokens) : undefined;

      if (request) handleInteraction(context, request.kind, request.payload);
    },
    clickNotification: (id: string) => {
      const target = tickets.get(id);

      if (!target || !options.isOwnedView()) return;

      tickets.delete(id);
      adapter.activate();

      // Another instance in the window: come home, opening the ticket or page as it loads.
      if (view.shown !== view.home && adapter.open) {
        adapter.open(homePage(view.home, target));
        view.shown = view.home;

        return;
      }

      deliver({ kind: 'navigate', target });
    },
    /** Shows another instance, or this Mac again, as the page's switcher would. */
    switchTo: (url: string) => {
      if (options.isOwnedView()) handleInteraction(context, 'switch', url);
    },
    /**
     * Tells the page the instances listed now, and comes home from one that has left, whose page
     * would otherwise keep its bridge.
     */
    instancesChanged: () => {
      deliverInstances();

      const left =
        view.shown !== home && !instances().some((instance) => instance.url === view.shown);

      if (!left || !adapter.open) return;

      adapter.open(`${home}/`);
      view.shown = home;
    },
    /** Follows what the window loaded, whether a switch, a link or the page itself took it there. */
    navigated: (url: unknown) => {
      const shown = originOf(url);

      view.shown = shown && instances().some((instance) => instance.url === shown) ? shown : home;
    },
    clear: () => {
      for (const id of tickets.keys()) adapter.dismiss?.(id);

      tickets.clear();
    },
  };
};
