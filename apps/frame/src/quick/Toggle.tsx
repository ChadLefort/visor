import type { ReactNode } from 'react';

import * as look from './look';

/**
 * A switch with its words beside it, the whole row a target, as the frame's other switches look
 * (`.switch`, which the dashboard's styles hold).
 */
export const Toggle = ({
  on,
  label,
  onToggle,
}: {
  on: boolean;
  label: ReactNode;
  onToggle: () => void;
}) => (
  <button type="button" role="switch" aria-checked={on} style={look.TOGGLE} onClick={onToggle}>
    <span className={on ? 'switch is-on' : 'switch'} aria-hidden="true">
      <span className="switch-thumb" />
    </span>
    {label}
  </button>
);
