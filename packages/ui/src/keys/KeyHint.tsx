import type { KeyAction } from '@visor/shared/keybindings';
import type { FC } from 'react';

import { keyLabel, useKeybindings } from './keymap';

export const KeyHint: FC<{ action: KeyAction }> = ({ action }) => {
  useKeybindings();

  const label = keyLabel(action);

  return label ? <kbd>{label}</kbd> : null;
};

type KeyCaptionProps = { action: KeyAction; text: string; className?: string };

/** A hint like "⌘↵ to save", or nothing when the action has no key. */
export const KeyCaption: FC<KeyCaptionProps> = ({ action, text, className }) => {
  useKeybindings();

  const label = keyLabel(action);

  return label ? (
    <span className={className} aria-hidden="true">
      {label} {text}
    </span>
  ) : null;
};
