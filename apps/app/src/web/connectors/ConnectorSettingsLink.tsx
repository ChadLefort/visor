import { Link, linkOptions } from '@tanstack/react-router';
import { CONNECTOR_SETTINGS } from '@visor/shared/integrations/connector-settings';
import type { FC } from 'react';

const LINKS = {
  beszel: linkOptions({
    to: '/settings/$section',
    params: { section: 'home-lab' },
    search: { setting: 'connector.beszel' },
  }),
  'home-assistant': linkOptions({
    to: '/bot/connectors',
    search: { connector: 'home-assistant' },
  }),
};

export type LinkedConnector = keyof typeof LINKS;

export const ConnectorSettingsLink: FC<{ connector: LinkedConnector }> = ({ connector }) => (
  <Link {...LINKS[connector]}>{CONNECTOR_SETTINGS[connector]}</Link>
);
