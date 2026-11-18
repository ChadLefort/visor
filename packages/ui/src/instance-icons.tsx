import type { InstanceIcon } from '@visor/shared/instances';
/* oxlint-disable react-doctor/only-export-components -- The icon labels sit beside the icons. */
import { Cloud, House, Laptop, type LucideIcon, Monitor, Server } from 'lucide-react';
import type { FC } from 'react';

import { BRAND_ICONS } from './instance-brand-icons';

const MACHINES: Partial<Record<InstanceIcon, LucideIcon>> = {
  laptop: Laptop,
  desktop: Monitor,
  server: Server,
  home: House,
  cloud: Cloud,
};

export const INSTANCE_ICON_LABELS: Record<InstanceIcon, string> = {
  laptop: 'Laptop',
  desktop: 'Desktop',
  server: 'Server',
  home: 'Home',
  cloud: 'Cloud',
  apple: 'Apple',
  ubuntu: 'Ubuntu',
  debian: 'Debian',
  fedora: 'Fedora',
  arch: 'Arch Linux',
  nixos: 'NixOS',
  linux: 'Linux',
  'raspberry-pi': 'Raspberry Visor',
};

/** A machine drawn with Lucide's strokes, or a system's filled logo. */
export const InstanceGlyph: FC<{ icon: InstanceIcon }> = ({ icon }) => {
  const Machine = MACHINES[icon];

  if (Machine) return <Machine size={14} strokeWidth={2.25} aria-hidden="true" />;

  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="currentColor" aria-hidden="true">
      <path d={BRAND_ICONS[icon]} />
    </svg>
  );
};
