import { FRAME_LIMITS } from '@visor/frame-shared/wire/frame';
import type { FrameInstance } from '@visor/frame-shared/wire/frame';
import { badgeInk } from '@visor/shared/appearance/themes';
import { instanceColor } from '@visor/shared/link/instances';
import type { InstanceIcon } from '@visor/shared/link/instances';
import type { LinkMember } from '@visor/shared/link/link';

import { clip } from '~/server/chats/text';

// The machines' icons the frame draws; the systems' logos show the name's first letter instead.
const GLYPHS: Partial<Record<InstanceIcon, FrameInstance['icon']>> = {
  laptop: 'laptop',
  desktop: 'monitor',
  server: 'server',
  home: 'house',
  cloud: 'cloud',
};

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
