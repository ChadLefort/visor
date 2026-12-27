import { CONNECTOR_SETTINGS } from '@visor/shared/integrations/connector-settings';
import type {
  DiscordSettingsView,
  DiscordStatus,
  DiscordUpdate,
} from '@visor/shared/integrations/discord';

import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';
import { createSerial } from '~/server/runtime/serialize';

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
  if (!tokenSet) return NOT_SET_UP;

  if (status?.error) return failing("Didn't connect");

  if (!status?.connected) return { state: 'connecting', text: 'Connecting' } as const;

  return connected(`Connected as ${status.bot}`, status.bot);
};

const facts = ({ token, homeChannel }: DiscordConfig) =>
  token
    ? ['Answers only you', homeChannel ? 'Crons post to the home channel' : 'No home channel']
    : [];

const settingsView = (
  config: DiscordConfig,
  connector: DiscordConnector | undefined,
): DiscordSettingsView => ({
  tokenSet: Boolean(config.token),
  ...(config.homeChannel ? { homeChannel: config.homeChannel } : {}),
  ...(connector ? { status: connector.status() } : {}),
  connection: connectionOf(Boolean(config.token), connector?.status()),
  facts: facts(config),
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

  const serial = createSerial();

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
    start: () => serial(reconnect),
    gateway: () => (connector?.status().connected ? connector.gateway : undefined),
    status: () => connector?.status(),
    settings,
    save: async (input: DiscordUpdate) => {
      await options.config.write(applyDiscordUpdate(await options.config.read(), input));
      await serial(reconnect);

      return settings();
    },
    deliver: async (chat: string, home: DiscordHome & { after?: string }) =>
      connector?.deliver(chat, home),
    openHome: async (chat: string, home: DiscordHome) => connector?.openHome(chat, home),
    notify: async (chat: string, text: string) => {
      if (!connector) {
        throw new Error(
          `Discord isn’t set up. Add a bot token under ${CONNECTOR_SETTINGS.discord}.`,
        );
      }

      await connector.notify(chat, text);
    },
    chats: async (): Promise<ReadonlySet<string>> => (await connector?.chats()) ?? new Set(),
    close: () =>
      serial(async () => {
        await connector?.close();
      }),
  };
};

export type DiscordService = ReturnType<typeof createDiscordService>;
