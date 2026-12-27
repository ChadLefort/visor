import { WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import { BrowserPartitionSchema } from '@visor/shared/browser/browser-partition';
import {
  isLinkedSignInPage,
  LINKED_SIGN_IN_PATH,
  linkedSignInPage,
  rememberablePage,
  signInNext,
} from '@visor/shared/link/link';
import type { ViewId } from '@visor/shared/navigation/views';
import { isItemPage, settingsPage } from '@visor/shared/navigation/web-shell';
import * as z from 'zod';

import type { DesktopHostSignIn } from './host';
import { bridgeDelivery, bridgeRequest } from './host-bridge';
import type { DesktopBridgeTokens } from './host-bridge';
import { desktopInstancesDelivery, desktopLookDelivery } from './interaction-preload';
import {
  DesktopNotificationSchema,
  DirectoryRequestSchema,
  FrameButtonsSchema,
  PageReportSchema,
  PaneHostRequestSchema,
  WorkingSchema,
} from './interactions';
import type {
  DesktopFrameButtons,
  DesktopInstance,
  DesktopNavigationTarget,
  DesktopNotificationPermission,
  DesktopSwitchStatus,
} from './interactions';
import { LaunchColorsSchema } from './launch-colors-schema';
import type { LaunchColors } from './launch-colors-schema';
import { MacPermissionRequestSchema } from './mac-permissions';
import type { MacPermissionAction } from './mac-permissions';
import { MenuKeysSchema, MenuViewsSchema } from './menu';
import type { MenuKeys } from './menu';
import { classifyNavigation } from './navigation';

// oxlint-disable-next-line visor/comments -- platform: no system notifications, macPermission macOS only
// Notifications are missing when the system has none to give, and macPermission off macOS.
type NativeInteractionAdapter = {
  notify?: (notification: { id: string; title: string; body: string }) => void;
  requestPermission?: () => Promise<DesktopNotificationPermission>;
  notificationPermission?: () => Promise<DesktopNotificationPermission>;
  dismiss?: (id: string) => void;
  macPermission?: (action: MacPermissionAction) => Promise<void>;
  activate: () => void;
  open: (url: string) => void;
  openExternal: (url: string) => void;
  signInInstance?: DesktopHostSignIn;
  placeButtons: (spot: DesktopFrameButtons) => void;
  setMenuKeys: (keys: MenuKeys) => void;
  setMenuViews: (views: ViewId[]) => void;
  restartBackend: (now: boolean) => void;
  stopBackend: () => void;
  quit: () => void;
  connectNetwork?: () => void;
  windowLook: () => WindowLook;
  setWindowLook: (look: WindowLook) => void;
  setLaunchColors: (colors: LaunchColors) => void;
  clearBrowser: (partition: string) => void;
  chooseFolder: () => Promise<string | undefined>;
  paneHost: () => Promise<string | undefined>;
  setWorking?: (count: number | undefined) => void;
};

type InteractionOptions = {
  origin: string;
  tokens: DesktopBridgeTokens;
  adapter: NativeInteractionAdapter;
  execute: (script: string) => void;
  isOwnedView: () => boolean;
  instances: () => readonly DesktopInstance[];
};

type InteractionContext = {
  adapter: NativeInteractionAdapter;
  tickets: Map<string, DesktopNavigationTarget>;
  lastPages: Map<string, string>;
  deliver: (message: unknown) => void;
  deliverTo: (origin: string, message: unknown) => void;
  deliverLook: (look: WindowLook) => void;
  deliverInstances: () => void;
  deliverSwitchStatus: (status: DesktopSwitchStatus) => void;
  reportDone: () => void;
  instances: () => readonly DesktopInstance[];
  view: {
    shown: string;
    committed: string;
    home: string;
    switchAttempt: number;
    switching: boolean;
  };
};

const SwitchSchema = z.union([
  z.string().transform((url) => ({ url, page: undefined })),
  z.object({ url: z.string(), page: z.string().optional() }),
]);

type Switching = Pick<
  InteractionContext,
  'adapter' | 'instances' | 'lastPages' | 'deliverSwitchStatus' | 'view'
>;

const withRememberedNext = (page: string, lastPages: Map<string, string>, url: string) => {
  const query = new URLSearchParams(page.slice(LINKED_SIGN_IN_PATH.length + 1));

  if (query.has('next')) return page;

  const claim = query.get('claim') ?? '';
  const next = signInNext(lastPages.get(url));

  return next ? linkedSignInPage(claim, next) : page;
};

const resolveSwitchPage = (
  url: string,
  page: string | undefined,
  lastPages: Map<string, string>,
  remember = true,
) => {
  if (page === undefined || page === '' || page === '/') {
    return remember ? (lastPages.get(url) ?? '/') : '/';
  }

  if (isLinkedSignInPage(page)) return remember ? withRememberedNext(page, lastPages, url) : page;

  if (isItemPage(page)) return page;

  return settingsPage(page) ?? '/';
};

const cancelPendingSwitch = ({
  deliverSwitchStatus,
  view,
}: Pick<Switching, 'deliverSwitchStatus' | 'view'>) => {
  view.switchAttempt += 1;

  if (view.switching) {
    view.switching = false;
    deliverSwitchStatus({ kind: 'idle' });
  }
};

const openInstance = (context: Switching, url: string, page?: string) => {
  const { adapter, instances, lastPages, view } = context;
  const instance = instances().find((listed) => listed.url === url);

  if (!instance) return;

  cancelPendingSwitch(context);
  adapter.open(`${url}${page ?? lastPages.get(url) ?? '/'}`);
  view.shown = url;
};

const switchToInstance = (context: Switching, url: string, explicitPage?: string) => {
  const { adapter, instances, lastPages, deliverSwitchStatus, view } = context;
  const instance = instances().find((listed) => listed.url === url);

  if (!instance) return;

  if (url === view.home || !adapter.signInInstance) {
    openInstance(context, url, explicitPage);

    return;
  }

  const attempt = ++view.switchAttempt;
  const next = signInNext(explicitPage ?? lastPages.get(url));

  view.switching = true;
  deliverSwitchStatus({ kind: 'switching', url, name: instance.name });
  void adapter
    .signInInstance(url, next)
    .catch(() => ({ ok: false as const }))
    .then((result) => {
      if (view.switchAttempt !== attempt) return;

      view.switching = false;
      deliverSwitchStatus({ kind: 'idle' });

      if (result === undefined) {
        openInstance(context, url, explicitPage);

        return;
      }

      if (!result.ok) {
        deliverSwitchStatus({ kind: 'failed', name: instance.name });

        return;
      }

      try {
        const parsed = new URL(result.url);

        if (parsed.origin === url) {
          openInstance(
            context,
            url,
            resolveSwitchPage(
              url,
              `${parsed.pathname}${parsed.search}`,
              lastPages,
              explicitPage === undefined,
            ),
          );

          return;
        }
      } catch {
        // Fall back to reporting failure on a malformed address.
      }

      deliverSwitchStatus({ kind: 'failed', name: instance.name });
    });
};

const switchInstance = (context: Switching, payload: unknown) => {
  const target = SwitchSchema.safeParse(payload);

  if (!target.success) return;

  openInstance(
    context,
    target.data.url,
    resolveSwitchPage(target.data.url, target.data.page, context.lastPages),
  );
};

const recordPage = (
  { lastPages, view }: Pick<InteractionContext, 'lastPages' | 'view'>,
  home: boolean,
  payload: unknown,
) => {
  if (!z.validate(PageReportSchema, payload) || payload.origin !== view.committed) return;

  if (home !== (payload.origin === view.home)) return;

  const clean = rememberablePage(payload.page);

  if (clean) lastPages.set(payload.origin, clean);
};

const applyLook = (
  adapter: InteractionContext['adapter'],
  deliverLook: InteractionContext['deliverLook'],
  payload: unknown,
) => {
  if (!z.validate(WindowLookSchema, payload)) return;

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

  void adapter
    .chooseFolder()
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

  void adapter
    .paneHost()
    .catch(() => undefined)
    .then((address) =>
      deliverTo(origin, { kind: 'pane-host', id, ...(address ? { address } : {}) }),
    );
};

const handleBackend = (
  adapter: NativeInteractionAdapter,
  kind: 'restart' | 'stop' | 'quit' | 'connect-network',
  payload: unknown,
) => {
  if (kind === 'restart') adapter.restartBackend(payload === 'now');
  else if (kind === 'stop') adapter.stopBackend();
  else if (kind === 'quit') adapter.quit();
  else adapter.connectNetwork?.();
};

const openLink = (
  { adapter, view }: Pick<InteractionContext, 'adapter' | 'view'>,
  kind: 'external' | 'new-window',
  payload: unknown,
) => {
  const link = classifyNavigation(payload, view.home);

  // Only plain http(s) links to other sites, whatever the page sends.
  if (link === 'external' || (kind === 'new-window' && link !== 'reject')) {
    adapter.openExternal(String(payload));
  }
};

const handleInteraction = (
  context: InteractionContext,
  home: boolean,
  kind: unknown,
  payload: unknown,
) => {
  const { adapter, tickets, deliver, deliverLook } = context;

  switch (kind) {
    case 'switch':
      switchInstance(context, payload);

      return;
    case 'page':
      recordPage(context, home, payload);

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
      if (z.validate(FrameButtonsSchema, payload)) adapter.placeButtons(payload);

      return;
    case 'menu-keys':
      if (z.validate(MenuKeysSchema, payload)) adapter.setMenuKeys(payload);

      return;
    case 'menu-views':
      if (z.validate(MenuViewsSchema, payload)) adapter.setMenuViews(payload);

      return;
    case 'clear-browser':
      if (z.validate(BrowserPartitionSchema, payload)) adapter.clearBrowser(payload);

      return;
    case 'look-request':
      deliverLook(adapter.windowLook());

      return;
    case 'look':
      applyLook(adapter, deliverLook, payload);

      return;
    case 'launch-colors': {
      const { data: colors } = LaunchColorsSchema.safeParse(payload);

      if (colors) adapter.setLaunchColors(colors);

      return;
    }
    case 'restart':
    case 'stop':
    case 'quit':
    case 'connect-network':
      handleBackend(adapter, kind, payload);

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
    case 'new-window':
      openLink(context, kind, payload);

      return;
    case 'working':
      if (z.validate(WorkingSchema, payload)) {
        adapter.setWorking?.(payload ?? undefined);
      }
  }
};

const SWITCHING_KINDS = new Set<unknown>([
  'switch',
  'page',
  'instances-request',
  'buttons',
  'menu-keys',
  'menu-views',
  'look-request',
  'external',
  'new-window',
  'clear-browser',
  'pane-host',
  'quit',
]);

const allowedRequest = (input: unknown, tokens: DesktopBridgeTokens) => {
  const request = bridgeRequest(input, tokens);

  if (request && (request.home || SWITCHING_KINDS.has(request.kind))) return request;
};

const parseUrl = (url: unknown) => {
  try {
    return new URL(String(url));
  } catch {
    return undefined;
  }
};

const homePage = (home: string, target: DesktopNavigationTarget) => `${home}${target.path}`;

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

const handleNotificationClick = (
  context: InteractionContext,
  reports: ReturnType<typeof createNoticeReports>,
  id: string,
) => {
  const { adapter, tickets, deliver, view } = context;
  const target = tickets.get(id);

  if (!target) return;

  tickets.delete(id);
  adapter.activate();

  if (target.instance) {
    switchToInstance(context, target.instance, target.path);

    return;
  }

  if (view.shown !== view.home) {
    cancelPendingSwitch(context);
    reports.add(id);
    adapter.open(homePage(view.home, target));
    view.shown = view.home;

    return;
  }

  cancelPendingSwitch(context);
  deliver({ kind: 'navigate', target: { ...target, id } });
};

const syncInstances = (context: InteractionContext) => {
  const { adapter, instances, lastPages, deliverInstances, view } = context;

  deliverInstances();

  const listed = new Set(instances().map((instance) => instance.url));

  for (const saved of lastPages.keys()) {
    if (!listed.has(saved)) lastPages.delete(saved);
  }

  if (view.shown !== view.home && !listed.has(view.shown)) {
    cancelPendingSwitch(context);
    adapter.open(`${view.home}${lastPages.get(view.home) ?? '/'}`);
    view.shown = view.home;
  }
};

const trackNavigation = (
  { instances, lastPages, view }: Pick<InteractionContext, 'instances' | 'lastPages' | 'view'>,
  url: unknown,
) => {
  const parsed = parseUrl(url);
  const shown = parsed?.origin;

  if (parsed && shown && instances().some((instance) => instance.url === shown)) {
    view.shown = shown;
    view.committed = shown;

    const clean = rememberablePage(`${parsed.pathname}${parsed.search}`);

    if (clean) lastPages.set(shown, clean);

    return;
  }

  view.shown = view.home;
  view.committed = view.home;
};

export const createDesktopInteractions = (options: InteractionOptions) => {
  const { adapter, instances } = options;
  const tickets = new Map<string, DesktopNavigationTarget>();
  const lastPages = new Map<string, string>();
  const home = new URL(options.origin).origin;
  const view = { shown: home, committed: home, home, switchAttempt: 0, switching: false };

  const deliverTo = (origin: string, message: unknown) => {
    if (options.isOwnedView()) {
      options.execute(bridgeDelivery('__durableDesktopReceive', origin, message));
    }
  };

  const deliver = (message: unknown) => deliverTo(view.home, message);

  const deliverLook = (look: WindowLook) => {
    if (options.isOwnedView()) options.execute(desktopLookDelivery(look));
  };

  const deliverInstances = () => {
    if (options.isOwnedView()) options.execute(desktopInstancesDelivery(instances()));
  };

  const deliverSwitchStatus = (status: DesktopSwitchStatus) =>
    deliverTo(view.shown, { kind: 'switch-status', status });

  const reports = createNoticeReports(view, deliver);

  const context: InteractionContext = {
    adapter,
    tickets,
    lastPages,
    deliver,
    deliverTo,
    deliverLook,
    deliverInstances,
    deliverSwitchStatus,
    reportDone: reports.report,
    instances,
    view,
  };

  return {
    receive: (detail: unknown) => {
      const request = options.isOwnedView() ? allowedRequest(detail, options.tokens) : undefined;

      if (request) handleInteraction(context, request.home, request.kind, request.payload);
    },
    clickNotification: (id: string) => {
      if (options.isOwnedView()) handleNotificationClick(context, reports, id);
    },
    dismissedNotification: (id: string) => {
      if (!tickets.delete(id) || !options.isOwnedView()) return;

      reports.add(id);
      reports.report();
    },
    switchTo: (url: string) => {
      if (options.isOwnedView()) switchToInstance(context, url);
    },
    /**
     * Tells the page the instances listed now, and comes home from one that has left, whose page
     * would otherwise keep its bridge.
     */
    instancesChanged: () => syncInstances(context),
    navigated: (url: unknown) => trackNavigation(context, url),
    clear: () => {
      for (const id of tickets.keys()) adapter.dismiss?.(id);

      tickets.clear();
    },
  };
};
