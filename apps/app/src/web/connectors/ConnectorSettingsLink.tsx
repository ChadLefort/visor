import { Link, linkOptions } from '@tanstack/react-router';
import type { FC } from 'react';

const SETTINGS = {
  beszel: {
    place: 'Settings, Home lab',
    link: linkOptions({
      to: '/settings/$section',
      params: { section: 'home-lab' },
      search: { setting: 'connector.beszel' },
    }),
  },
  'home-assistant': {
    place: 'Bot, Connectors',
    link: linkOptions({ to: '/bot/connectors', search: { connector: 'home-assistant' } }),
  },
};

export type LinkedConnector = keyof typeof SETTINGS;

export const ConnectorSettingsLink: FC<{ connector: LinkedConnector }> = ({ connector }) => {
  const { place, link } = SETTINGS[connector];

  return <Link {...link}>{place}</Link>;
};
