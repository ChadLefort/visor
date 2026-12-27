import type { ConnectorId } from './connector-words';

export const CONNECTOR_SETTINGS = {
  beszel: 'Settings, Home lab',
  discord: 'Bot, Connectors',
  google: 'Bot, Connectors',
  'home-assistant': 'Bot, Connectors',
  homepage: 'Settings, Home lab',
  immich: 'Settings, Frame',
  vault: 'Bot, Connectors',
} as const satisfies Record<ConnectorId, string>;
