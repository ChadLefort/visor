import type { KeyGroup } from '@visor/shared/keybindings';
import type { FC } from 'react';

import { groupLook } from './key-looks';

/** Beside a section's name in the key lists. */
export const KeyGroupIcon: FC<{ group: KeyGroup }> = ({ group }) => {
  const { icon: Icon, color } = groupLook(group);

  return <Icon size={14} style={{ color }} aria-hidden="true" />;
};
