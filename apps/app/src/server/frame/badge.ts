import { badgeInk } from '@visor/shared/appearance/themes';
import { FRAME_LIMITS, type FrameInstance } from '@visor/shared/frame';
import { instanceColor, type InstanceIcon } from '@visor/shared/instances';
import type { LinkMember } from '@visor/shared/link';

import { clip } from '~/server/chats/text';

// The machines' icons the frame draws; the systems' logos show the name's first letter instead.
const GLYPHS: Partial<Record<InstanceIcon, FrameInstance['icon']>> = {
  laptop: 'laptop',
  desktop: 'monitor',
  server: 'server',
  home: 'house',
  cloud: 'cloud',
};

/**
 * A linked instance as the frame's badge shows it, as the app's: its color and icon from Settings,
 * or its letter on the color its name gives once it's no longer linked.
 */
export const badgeOf = (
  instance: string,
  agent: string | undefined,
  members: readonly LinkMember[],
) => {
  const member = members.find((item) => item.url === instance);
  const name = member?.name ?? agent ?? instance;
  const color = instanceColor(member?.color ? { name, color: member.color } : { name });
  const icon = member?.icon && GLYPHS[member.icon];

  return {
    name: clip(name, FRAME_LIMITS.title),
    color,
    ink: badgeInk(color),
    ...(icon ? { icon } : {}),
  } satisfies FrameInstance;
};
