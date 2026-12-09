import type { KeyAction } from '@visor/shared/navigation/keybindings';
import type { FC } from 'react';

import { useKeyLabel } from './keymap';

export const KeyHint: FC<{ action: KeyAction }> = ({ action }) => {
  const label = useKeyLabel(action);

  return label ? <kbd>{label}</kbd> : null;
};

type KeyCaptionProps = { action: KeyAction; text: string; className?: string };

export const KeyCaption: FC<KeyCaptionProps> = ({ action, text, className }) => {
  const label = useKeyLabel(action);

  return label ? (
    <span className={className} aria-hidden="true">
      {label} {text}
    </span>
  ) : null;
};
