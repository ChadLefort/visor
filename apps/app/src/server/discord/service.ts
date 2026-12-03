import type {
  DiscordSettingsView,
  DiscordStatus,
  DiscordUpdate,
} from '@visor/shared/integrations/discord';

import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';

import { applyDiscordUpdate } from './config';
import type { DiscordConfig, DiscordConfigStore } from './config';
import { createDiscordConnector } from './connector';
import type { ConnectorOptions, DiscordConnector, DiscordSettings } from './connector';
import type { DiscordGateway } from './gateway';
import type { DiscordHome } from './reply-task';

type ServiceOptions = Omit<ConnectorOptions, keyof DiscordSettings> & {
  config: DiscordConfigStore;
  openGateway: (token: string) => DiscordGateway | Promise<DiscordGateway>;
};

const connectionOf = (tokenSet: boolean, status: DiscordStatus | undefined) => {
  if (!tokenSet || !status) return NOT_SET_UP;

  if (status.error) return failing("Didn't connect");

  if (!status.connected) return { state: 'off', text: 'Connecting' } as const;

  return connected(`Connected as ${status.bot}`);
};

const settingsView = (
  config: DiscordConfig,
  connector: DiscordConnector | undefined,
): DiscordSettingsView => ({
  tokenSet: Boolean(config.token),
  ...(config.homeChannel ? { homeChannel: config.homeChannel } : {}),
  ...(connector ? { status: connector.status() } : {}),
  connection: connectionOf(Boolean(config.token), connector?.status()),
});

const connectorFor = async (options: ServiceOptions, token: string, config: DiscordConfig) =>
  createDiscordConnector({
    ...options,
    gateway: await options.openGateway(token),
    homeChannel: config.homeChannel,
  });

export const createDiscordService = (options: ServiceOptions) => {
  let config: DiscordConfig = {};
  let connector: DiscordConnector | undefined;

  let connecting = Promise.resolve();

  // Saves and the boot connect take turns, so two quick saves can't leave two bots logged in.
  const connect = () => {
    connecting = connecting.then(reconnect, reconnect);

    return connecting;
  };

  const reconnect = async () => {
    const previous = connector;

    connector = undefined;
    await previous?.close().catch(() => {
      // A failed old connection close must not block reconnecting with new credentials.
    });
    config = await options.config.read();

    if (!config.token) return;

    connector = await connectorFor(options, config.token, config);
    await connector.start();
  };

  const settings = () => settingsView(config, connector);

  return {
    start: connect,
    // Only a connected bot can post; a reply waits while it reconnects.
    gateway: () => (connector?.status().connected ? connector.gateway : undefined),
    status: () => connector?.status(),
    settings,
    save: async (input: DiscordUpdate) => {
      await options.config.write(applyDiscordUpdate(await options.config.read(), input));
      await connect();

      return settings();
    },
    deliver: async (chat: string, home: DiscordHome & { after?: string }) =>
      connector?.deliver(chat, home),
    openHome: async (chat: string, home: DiscordHome) => connector?.openHome(chat, home),
    notify: async (chat: string, text: string) => {
      if (!connector) {
        throw new Error('Discord isn’t set up. Add a bot token under Bot, Connectors.');
      }

      await connector.notify(chat, text);
    },
    chats: async (): Promise<ReadonlySet<string>> => (await connector?.chats()) ?? new Set(),
    close: async () => {
      await connecting;
      await connector?.close();
    },
  };
};

export type DiscordService = ReturnType<typeof createDiscordService>;
