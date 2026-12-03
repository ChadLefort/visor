import { LaunchColorsSchema } from '@visor/shared/appearance/launch-colors';
import type { LaunchColors } from '@visor/shared/appearance/launch-colors';
import { WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import { BrowserPartitionSchema } from '@visor/shared/browser/browser-partition';
import { isLinkedSignInPage } from '@visor/shared/link/link';
import type { ViewId } from '@visor/shared/navigation/views';
import { isItemPage, settingsPage } from '@visor/shared/navigation/web-shell';
import * as z from 'zod';

import {
  desktopInstancesDelivery,
  desktopInteractionDelivery,
  desktopLookDelivery,
} from './interaction-preload';
import type { DesktopBridgeTokens } from './interaction-preload';
import {
  DesktopNotificationSchema,
  DirectoryRequestSchema,
  FrameButtonsSchema,
  PaneHostRequestSchema,
} from './interactions';
import type {
  DesktopFrameButtons,
  DesktopInstance,
  DesktopNavigationTarget,
  DesktopNotificationPermission,
} from './interactions';
import { MacPermissionRequestSchema } from './mac-permissions';
import type { MacPermissionAction } from './mac-permissions';
import { MenuKeysSchema, MenuViewsSchema } from './menu';
import type { MenuKeys } from './menu';
import { classifyNavigation } from './navigation';

type NativeInteractionAdapter = {
  notify?: (notification: { id: string; title: string; body: string }) => void;
  activate: () => void;
  requestPermission?: () => Promise<DesktopNotificationPermission>;
  notificationPermission?: () => Promise<DesktopNotificationPermission>;
  macPermission?: (action: MacPermissionAction) => Promise<void>;
  dismiss?: (id: string) => void;
  open?: (url: string) => void;
  openExternal?: (url: string) => void;
  unbridged?: (instance: DesktopInstance) => void;
  placeButtons?: (spot: DesktopFrameButtons) => void;
  setMenuKeys?: (keys: MenuKeys) => void;
  setMenuViews?: (views: ViewId[]) => void;
  restartBackend?: (now: boolean) => void;
  stopBackend?: () => void;
  windowLook?: () => WindowLook;
  setWindowLook?: (look: WindowLook) => void;
  setLaunchColors?: (colors: LaunchColors) => void;
  clearBrowser?: (partition: string) => void;
  chooseFolder?: () => Promise<string | undefined>;
  paneHost?: () => Promise<string | undefined>;
};

type InteractionOptions = {
  origin: string;
  tokens: DesktopBridgeTokens;
  adapter: NativeInteractionAdapter;
  execute: (script: string) => void;
  isOwnedView: () => boolean;
  instances?: () => readonly DesktopInstance[];
  bridges?: (origin: string) => boolean;
};

type InteractionContext = {
  adapter: NativeInteractionAdapter;
  tickets: Map<string, DesktopNavigationTarget>;
  deliver: (message: unknown) => void;
  deliverTo: (origin: string, message: unknown) => void;
  deliverLook: (look: WindowLook) => void;
  deliverInstances: () => void;
  reportDone: () => void;
  instances: () => readonly DesktopInstance[];
  bridges: (origin: string) => boolean;
  view: { shown: string; home: string };
};

const SwitchSchema = z.union([
  z.string().transform((url) => ({ url, page: undefined })),
  z.object({ url: z.string(), page: z.string().optional() }),
]);

type Switching = Pick<InteractionContext, 'adapter' | 'instances' | 'bridges' | 'view'>;

const openInstance = (
  { adapter, instances, bridges, view }: Switching,
  url: string,
  page: string,
) => {
  const instance = instances().find((listed) => listed.url === url);

  if (!instance) return;

  // Its page would load with no bridge, so no switcher back and no room for the window's buttons.
  if (!bridges(url)) {
    adapter.unbridged?.(instance);

    return;
  }

  adapter.open?.(`${url}${page}`);
  view.shown = url;
};

const switchInstance = (context: Switching, payload: unknown) => {
  const target = SwitchSchema.safeParse(payload);

  if (!target.success) return;

  const { url, page = '' } = target.data;

  openInstance(
    context,
    url,
    isLinkedSignInPage(page) || isItemPage(page) ? page : (settingsPage(page) ?? '/'),
  );
};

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

const chooseDirectory = (
  adapter: InteractionContext['adapter'],
  deliver: InteractionContext['deliver'],
  payload: unknown,
) => {
  if (!z.validate(DirectoryRequestSchema, payload)) return;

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
      context.reportDone();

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
      if (z.validate(LaunchColorsSchema, payload)) {
        adapter.setLaunchColors?.({ background: payload.background, accent: payload.accent });
      }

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
      chooseDirectory(adapter, deliver, payload);

      return;
    case 'pane-host':
      answerPaneHost(context, payload);

      return;
    case 'external':
      // Only plain http(s) links to other sites, whatever the page sends.
      if (classifyNavigation(payload, view.home) === 'external') {
        adapter.openExternal?.(String(payload));
      }
  }
};

const BridgeRequestSchema = z.object({
  token: z.string(),
  kind: z.unknown(),
  payload: z.optional(z.unknown()),
});

const allowedRequest = (input: unknown, tokens: DesktopBridgeTokens) => {
  const parsed = BridgeRequestSchema.safeParse(input);

  if (!parsed.success) return undefined;

  const detail = parsed.data;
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

  return { kind: detail.kind, payload: detail.payload };
};

const originOf = (url: unknown) => {
  try {
    return new URL(String(url)).origin;
  } catch {
    return undefined;
  }
};

const homePage = (home: string, target: DesktopNavigationTarget) => `${home}${target.path}`;

// oxlint-disable-next-line visor/comments
// Notices opened or swept away in Notification Center, for the home page to tell its Visor. While
// another instance's page is in the window, they wait for the home page to load again.
const createNoticeReports = (
  view: InteractionContext['view'],
  deliver: InteractionContext['deliver'],
) => {
  const done: string[] = [];

  return {
    add: (id: string) => {
      done.push(id);
    },
    report: () => {
      if (view.shown !== view.home || !done.length) return;

      deliver({ kind: 'notices-done', ids: done.splice(0) });
    },
  };
};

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

  const reports = createNoticeReports(view, deliver);

  const context = {
    adapter,
    tickets,
    deliver,
    deliverTo,
    deliverLook,
    deliverInstances,
    reportDone: reports.report,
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

      if (target.instance) {
        openInstance(context, target.instance, target.path);

        return;
      }

      if (view.shown !== view.home && adapter.open) {
        reports.add(id);
        adapter.open(homePage(view.home, target));
        view.shown = view.home;

        return;
      }

      deliver({ kind: 'navigate', target: { ...target, id } });
    },
    dismissedNotification: (id: string) => {
      if (!tickets.delete(id) || !options.isOwnedView()) return;

      reports.add(id);
      reports.report();
    },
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
