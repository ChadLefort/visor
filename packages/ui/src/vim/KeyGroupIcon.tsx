import type { KeyGroup } from '@visor/shared/navigation/keybindings';
import type { FC } from 'react';

import { groupLook } from './key-looks';

export const KeyGroupIcon: FC<{ group: KeyGroup }> = ({ group }) => {
  const { icon: Icon, color } = groupLook(group);

  return <Icon size={14} style={{ color }} aria-hidden="true" />;
};
