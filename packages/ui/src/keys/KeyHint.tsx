import type { KeyAction } from '@visor/shared/navigation/keybindings';
import type { FC } from 'react';

import { useKeyLabel } from './keymap';

export const KeyHint: FC<{ action: KeyAction }> = ({ action }) => {
  const label = useKeyLabel(action);

  return label ? <kbd>{label}</kbd> : null;
};
