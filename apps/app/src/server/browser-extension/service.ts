import {
  EXTENSION_LIMITS,
  type ExtensionCapture,
  ExtensionConversationsSchema,
  type ExtensionDelivery,
  ExtensionInstanceListSchema,
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser-extension';
import type { Dashboard } from '@visor/shared/dashboard';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';

import type { SecretRow } from '@/server/database/secret-rows';
import type { LinkService } from '@/server/link/service';

import { createExtensionControlService } from './control-service';
import { createExtensionInbox } from './inbox';
import { createExtensionPairings } from './pairing';

type ExtensionOptions = {
  origin: string;
  row: SecretRow;
  settings: () => Promise<SettingsValues>;
  dashboard: () => Promise<Dashboard>;
  instanceStatus?: () => Promise<Record<string, boolean>>;
  link: Pick<LinkService, 'view' | 'sender' | 'extensionRequest'>;
};

type ExtensionState = {
  options: ExtensionOptions;
  inbox: ReturnType<typeof createExtensionInbox>;
  relays: Map<string, { url: string; authorized: () => Promise<boolean> }>;
};

const unavailable = () =>
  new WorkflowControlError(
    'unavailable',
    'The pairing, linked instance, or destination changed. Reconnect and try again.',
  );

const isDestination = ({ options }: ExtensionState, url: string) => {
  const group = options.link.view();

  return (
    url === options.origin ||
    (group.linked &&
      group.members.some((member) => member.url === url && member.url !== group.self))
  );
};

const assertAllowed = async (
  state: ExtensionState,
  url: string,
  authorized: () => Promise<boolean>,
) => {
  if (!(await authorized()) || !isDestination(state, url)) throw unavailable();
};

const localConversations = async ({ options, inbox }: ExtensionState) => {
  const dashboard = await options.dashboard();

  // Open ones only: an archived conversation is out of the dashboard unless it's running.
  const conversations = [...dashboard.tickets, ...(dashboard.chats ?? [])]
    .filter((item) => !item.archivedAt)
    .slice(0, EXTENSION_LIMITS.conversations)
    .map(({ key, summary }) => ({ key, title: summary.slice(0, EXTENSION_LIMITS.title) }));

  return ExtensionConversationsSchema.parse({ conversations, receivers: inbox.receivers() });
};

const localDelivery = (
  state: ExtensionState,
  capture: ExtensionDelivery,
  authorized: () => Promise<boolean>,
  signal?: AbortSignal,
) =>
  state.inbox.deliver(
    capture,
    async () => {
      const known = (await localConversations(state)).conversations.some(
        (conversation) => conversation.key === capture.key,
      );

      return known && (await authorized());
    },
    signal,
  );

const instanceAvailability = (online: boolean | undefined) => {
  if (online === undefined) return 'unknown';

  return online ? 'available' : 'unavailable';
};

const instances = async (state: ExtensionState, authorized: () => Promise<boolean>) => {
  const { options } = state;

  await assertAllowed(state, options.origin, authorized);

  const [settings, status] = await Promise.all([
    options.settings(),
    options.instanceStatus?.() ?? Promise.resolve<Record<string, boolean>>({}),
  ]);

  await assertAllowed(state, options.origin, authorized);

  const group = options.link.view();
  const others = group.linked ? group.members.filter((member) => member.url !== group.self) : [];

  return ExtensionInstanceListSchema.parse({
    instances: [
      {
        name: settings.instanceName ?? 'Visor',
        url: options.origin,
        color: settings.instanceColor,
        icon: settings.instanceIcon,
        availability: 'available',
      },
      ...others.map(({ name, url, color, icon }) => ({
        name,
        url,
        color,
        icon,
        availability: instanceAvailability(status[url]),
      })),
    ],
  });
};

const conversations = async (
  state: ExtensionState,
  url: string,
  authorized: () => Promise<boolean>,
  signal?: AbortSignal,
) => {
  await assertAllowed(state, url, authorized);

  const response =
    url === state.options.origin
      ? await localConversations(state)
      : await state.options.link.extensionRequest(url, LINK_EXTENSION_CONVERSATIONS, {}, signal);

  await assertAllowed(state, url, authorized);

  return response;
};

const capture = async (
  state: ExtensionState,
  input: ExtensionCapture,
  authorized: () => Promise<boolean>,
  signal?: AbortSignal,
) => {
  await assertAllowed(state, input.origin, authorized);

  const { origin: destination, ...delivery } = input;
  const current = async () => (await authorized()) && isDestination(state, destination);

  if (destination === state.options.origin) {
    const response = await localDelivery(state, delivery, current, signal);

    await assertAllowed(state, destination, authorized);

    return response;
  }

  if (state.relays.size >= EXTENSION_LIMITS.pendingCaptures)
    throw new WorkflowControlError('unavailable', 'Too many captures are waiting.');

  const authorization = crypto.randomUUID();

  state.relays.set(authorization, { url: destination, authorized: current });

  try {
    await assertAllowed(state, destination, authorized);

    const response = await state.options.link.extensionRequest(
      destination,
      LINK_EXTENSION_CAPTURE,
      { authorization, capture: delivery },
      signal,
    );

    await assertAllowed(state, destination, authorized);

    if (response.id !== delivery.id) throw unavailable();

    return response;
  } finally {
    state.relays.delete(authorization);
  }
};

const linkedConversations = async (state: ExtensionState, headers: Headers) => {
  const { link } = state.options;
  const sender = link.sender(headers);

  if (!sender) throw unavailable();

  const response = await localConversations(state);

  if (link.sender(headers) !== sender) throw unavailable();

  return response;
};

const linkedAuthorize = async (state: ExtensionState, headers: Headers, authorization: string) => {
  const { link } = state.options;
  const sender = link.sender(headers);
  const relay = state.relays.get(authorization);
  const authorized = Boolean(sender && relay?.url === sender && (await relay.authorized()));

  return {
    authorized:
      authorized && state.relays.get(authorization) === relay && link.sender(headers) === sender,
  };
};

const linkedCapture = async (
  state: ExtensionState,
  headers: Headers,
  authorization: string,
  delivery: ExtensionDelivery,
  signal?: AbortSignal,
) => {
  const { link } = state.options;
  const sender = link.sender(headers);

  if (!sender) throw unavailable();

  const response = await localDelivery(
    state,
    delivery,
    async () => {
      if (link.sender(headers) !== sender) return false;

      const permission = await link.extensionRequest(
        sender,
        LINK_EXTENSION_AUTHORIZE,
        { authorization },
        signal,
      );

      return permission.authorized && link.sender(headers) === sender;
    },
    signal,
  );

  if (link.sender(headers) !== sender) throw unavailable();

  return response;
};

export const createBrowserExtension = (options: ExtensionOptions) => {
  const inbox = createExtensionInbox();
  const state: ExtensionState = { options, inbox, relays: new Map() };

  const control = createExtensionControlService({
    origin: options.origin,
    link: options.link,
    known: async (origin, key, authorized) =>
      (await conversations(state, origin, authorized)).conversations.some(
        (entry) => entry.key === key,
      ),
  });

  const pairings = createExtensionPairings(options.row, options.origin);
  // Desktop windows listen for captures only while an extension is paired.
  const pairingListeners = new Set<() => void>();

  const pairingsChanged = () => {
    for (const listener of pairingListeners) listener();
  };

  return {
    control,
    pairings: {
      ...pairings,
      redeem: async (code: string, extensionOrigin: string) => {
        const pairing = await pairings.redeem(code, extensionOrigin);

        pairingsChanged();

        return pairing;
      },
      revoke: async (id: string) => {
        await pairings.revoke(id);
        control.revokePairing(id);
        pairingsChanged();
      },
      subscribe: (listener: () => void) => {
        pairingListeners.add(listener);

        return () => void pairingListeners.delete(listener);
      },
    },
    inbox,
    instances: instances.bind(null, state),
    conversations: conversations.bind(null, state),
    capture: capture.bind(null, state),
    linkedConversations: linkedConversations.bind(null, state),
    linkedAuthorize: linkedAuthorize.bind(null, state),
    linkedCapture: linkedCapture.bind(null, state),
    close: () => {
      control.close();
      state.relays.clear();
      inbox.close();
    },
  };
};

export type BrowserExtensionService = ReturnType<typeof createBrowserExtension>;
