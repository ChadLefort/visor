import { type CSSProperties, useEffect } from 'react';

import { useFrame } from '../data/store';
import { dimOpacity, screenLevel } from '../time/schedule';

// Inline, as the first paint's CSS is at its budget. Over everything but the top layer's dialogs,
// and never in a finger's way.
const COVER: CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  zIndex: 100,
  background: '#000000',
  pointerEvents: 'none',
};

/**
 * The owner's brightness on a screen whose backlight the page can't set: black over the whole page,
 * at the night clock's level while `dark`, else the day's, and the level a finger drags at once.
 * Without a day level the screen stays as the frame's own brightness has it.
 */
export const Dim = ({ dark }: { dark: boolean }) => {
  const brightness = useFrame('brightness');
  const preview = useFrame('preview');
  const opacity = dimOpacity(screenLevel(brightness, dark, preview));

  // For the modal dialogs' cards, which dim themselves (`.has-dim`); `:root`'s style is the theme's.
  useEffect(() => document.body.style.setProperty('--screen-dim', String(opacity)), [opacity]);

  return opacity > 0 ? (
    <div className="screen-dim" aria-hidden="true" style={{ ...COVER, opacity }} />
  ) : null;
};
