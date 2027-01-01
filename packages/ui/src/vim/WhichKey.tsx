import { ArrowRight } from 'lucide-react';
import type { FC } from 'react';

import { toneColor } from './key-looks';
import type { KeyLook } from './key-looks';
import './assets/vim.css';

type WhichKeyEntry = {
  id: string;
  key: string;
  label: string;
  look?: KeyLook;
  leads?: boolean;
};

type WhichKeyProps = { entries: readonly WhichKeyEntry[] };

// Keep the role="status" live region mounted so screen readers announce entries when they appear.
export const WhichKey: FC<WhichKeyProps> = ({ entries }) => (
  <div role="status">
    {entries.length > 0 && (
      <div className="which-key" data-popup>
        <ul aria-label="Next keys">
          {entries.map(({ id, key, label, look, leads }) => (
            <li key={id}>
              <kbd>{key}</kbd>
              <ArrowRight className="which-key-arrow" size={12} aria-hidden="true" />
              <span className="which-key-icon" style={look && { color: toneColor(look.tone) }}>
                {look && <look.icon size={14} aria-hidden="true" />}
              </span>
              <span className={leads ? 'which-key-leads' : undefined}>
                {leads ? `+${label}` : label}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )}
  </div>
);
