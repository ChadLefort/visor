import { cssVars } from '@visor/shared/appearance/css-vars';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import {
  BeszelIcon,
  DiscordIcon,
  GoogleIcon,
  HomeAssistantIcon,
  HomepageIcon,
  ImmichIcon,
  VaultwardenIcon,
} from '@visor/ui/marks/BrandIcons';
import type { ComponentType, FC } from 'react';

import './assets/connectors.css';

type Icon = ComponentType<{ size?: number; colored?: boolean }> & { brandColor?: string };

const ICONS: Record<ConnectorId, Icon> = {
  beszel: BeszelIcon,
  discord: DiscordIcon,
  google: GoogleIcon,
  'home-assistant': HomeAssistantIcon,
  homepage: HomepageIcon,
  immich: ImmichIcon,
  vault: VaultwardenIcon,
};

export const ConnectorMark: FC<{ connector: ConnectorId }> = ({ connector }) => {
  const Icon = ICONS[connector];

  return (
    <span
      className="connector-mark"
      data-branded={Icon.brandColor ? '' : undefined}
      style={Icon.brandColor ? cssVars({ '--brand': Icon.brandColor }) : undefined}
      aria-hidden="true"
    >
      <Icon size={22} colored />
    </span>
  );
};
