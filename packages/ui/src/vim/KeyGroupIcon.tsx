import type { KeyGroup } from '@visor/shared/navigation/keybindings';
import type { FC } from 'react';

import { groupLook, toneColor } from './key-looks';

export const KeyGroupIcon: FC<{ group: KeyGroup }> = ({ group }) => {
  const { icon: Icon, tone } = groupLook(group);

  return <Icon size={14} style={{ color: toneColor(tone) }} aria-hidden="true" />;
};
