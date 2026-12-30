import {
  isLinkedSignInPage,
  LINKED_SIGN_IN_PATH,
  linkedSignInPage,
  rememberablePage,
  signInNext,
} from '@visor/shared/link/link';
import { isItemPage, settingsPage } from '@visor/shared/navigation/web-shell';
import * as z from 'zod';

import { bridgeDelivery, bridgeRequest } from './host-bridge';
import type { DesktopBridgeTokens } from './host-bridge';
import { desktopInstancesDelivery } from './interaction-preload';
import {
  BrowserPartitionSchema,
  DesktopNotificationSchema,
  DirectoryRequestSchema,
  PageReportSchema,
  WorkingSchema,
} from './interactions';
import type { DesktopInstance, DesktopNotification } from './interactions';
import { LaunchColorsSchema } from './launch-colors-schema';
import type { LaunchColors } from './launch-colors-schema';
import { classifyNavigation } from './navigation';

type NativeInteractionAdapter = {
  notify?: (notification: DesktopNotification) => void;
  open: (url: string) => void;
  openExternal: (url: string) => void;
  restartBackend: (now: boolean) => void;
  stopBackend: () => void;
  quit: () => void;
  connectNetwork?: () => void;
  setLaunchColors: (colors: LaunchColors) => void;
  clearBrowser: (partition: string) => void;
  chooseFolder: () => Promise<string | undefined>;
  setWorking?: (count: number | undefined) => void;
  readInstances?: () => void;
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
  lastPages: Map<string, string>;
  deliver: (message: unknown) => void;
  deliverInstances: () => void;
  instances: () => readonly DesktopInstance[];
  view: {
    shown: string;
    committed: string;
    home: string;
  };
};

const SwitchSchema = z.union([
  z.string().transform((url) => ({ url, page: undefined })),
  z.object({ url: z.string(), page: z.string().optional() }),
]);

type Switching = Pick<InteractionContext, 'adapter' | 'instances' | 'lastPages' | 'view'>;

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
) => {
  if (page === undefined || page === '' || page === '/') return lastPages.get(url) ?? '/';

  if (isLinkedSignInPage(page)) return withRememberedNext(page, lastPages, url);

  if (isItemPage(page)) return page;

  return settingsPage(page) ?? '/';
};

const switchInstance = ({ adapter, instances, lastPages, view }: Switching, payload: unknown) => {
  const target = SwitchSchema.safeParse(payload);

  if (!target.success) return;

  const { url, page } = target.data;

  if (!instances().some((listed) => listed.url === url)) return;

  adapter.open(`${url}${resolveSwitchPage(url, page, lastPages)}`);
  view.shown = url;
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
  const { adapter, deliver } = context;

  switch (kind) {
    case 'switch':
      switchInstance(context, payload);

      return;
    case 'page':
      recordPage(context, home, payload);

      return;
    case 'instances-request':
      adapter.readInstances?.();
      context.deliverInstances();

      return;
    case 'notify':
      if (z.validate(DesktopNotificationSchema, payload)) adapter.notify?.(payload);

      return;
    case 'clear-browser':
      if (z.validate(BrowserPartitionSchema, payload)) adapter.clearBrowser(payload);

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
    case 'choose-folder':
      chooseDirectory(adapter, deliver, payload);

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
  'external',
  'new-window',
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

const syncInstances = (context: InteractionContext) => {
  const { adapter, instances, lastPages, deliverInstances, view } = context;

  deliverInstances();

  const listed = new Set(instances().map((instance) => instance.url));

  for (const saved of lastPages.keys()) {
    if (!listed.has(saved)) lastPages.delete(saved);
  }

  if (view.shown !== view.home && !listed.has(view.shown)) {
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
  const lastPages = new Map<string, string>();
  const home = new URL(options.origin).origin;
  const view = { shown: home, committed: home, home };

  const deliver = (message: unknown) => {
    if (options.isOwnedView()) {
      options.execute(bridgeDelivery('__durableDesktopReceive', view.home, message));
    }
  };

  const deliverInstances = () => {
    if (options.isOwnedView()) options.execute(desktopInstancesDelivery(instances()));
  };

  const context: InteractionContext = {
    adapter,
    lastPages,
    deliver,
    deliverInstances,
    instances,
    view,
  };

  return {
    receive: (detail: unknown) => {
      const request = options.isOwnedView() ? allowedRequest(detail, options.tokens) : undefined;

      if (request) handleInteraction(context, request.home, request.kind, request.payload);
    },
    /**
     * Tells the page the instances listed now, and comes home from one that has left, whose page
     * would otherwise keep its bridge.
     */
    instancesChanged: () => syncInstances(context),
    navigated: (url: unknown) => trackNavigation(context, url),
  };
};
