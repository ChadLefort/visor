import { ArrowRight } from 'lucide-react';
import type { FC } from 'react';

import type { KeyLook } from './key-looks';
import './assets/vim.css';

type WhichKeyEntry = {
  id: string;
  key: string;
  label: string;
  look?: KeyLook;
  /** Leads to more keys, as `+Code` does. */
  leads?: boolean;
};

type WhichKeyProps = { entries: readonly WhichKeyEntry[] };

/**
 * The keys that can come next, in the bottom right corner. It fades in after a moment, so a quick
 * command never flashes it. The live region stays on the page, since one that arrives with its
 * content often goes unannounced.
 */
export const WhichKey: FC<WhichKeyProps> = ({ entries }) => (
  <div role="status">
    {entries.length > 0 && (
      <div className="which-key" data-popup>
        <ul aria-label="Next keys">
          {entries.map(({ id, key, label, look, leads }) => (
            <li key={id}>
              <kbd>{key}</kbd>
              <ArrowRight className="which-key-arrow" size={12} aria-hidden="true" />
              <span className="which-key-icon" style={{ color: look?.color }}>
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
