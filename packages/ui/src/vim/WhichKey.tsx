import { cssVars } from '@visor/shared/appearance/css-vars';
import { ChevronRight, Keyboard } from 'lucide-react';
import { Fragment } from 'react';
import type { FC } from 'react';

import { toneColor } from './key-looks';
import type { KeyLook } from './key-looks';
import './assets/vim.css';

type WhichKeyEntry = { keys: readonly string[]; label: string; look?: KeyLook; leads?: boolean };

type WhichKeyListProps = { label: string; entries: readonly WhichKeyEntry[]; columns: number };

const LONG_LIST = 12;

const WhichKeyList: FC<WhichKeyListProps> = ({ label, entries, columns }) => (
  <ul
    aria-label={label}
    style={cssVars({
      '--which-key-rows': Math.ceil(entries.length / columns),
      '--which-key-keys': `${Math.max(...entries.map(({ keys }) => keys.join(' ').length))}ch`,
    })}
  >
    {entries.map(({ keys, label: does, look }) => {
      const Icon = look?.icon ?? Keyboard;

      return (
        <li key={keys.join(' ')}>
          <kbd>{keys.join(' ')}</kbd>
          <Icon
            size={16}
            aria-hidden="true"
            style={{ color: look ? toneColor(look.tone) : 'var(--muted)' }}
          />
          <span>{does}</span>
        </li>
      );
    })}
  </ul>
);

const Trail: FC<{ trail: readonly string[] }> = ({ trail }) => (
  <p className="which-key-trail">
    {trail.map((step, index) => (
      <Fragment key={trail.slice(0, index + 1).join(' ')}>
        {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
        <span>{step}</span>
      </Fragment>
    ))}
  </p>
);

type WhichKeyProps = { entries: readonly WhichKeyEntry[]; trail: readonly string[] };

// Keep the role="status" live region mounted so screen readers announce entries when they appear.
export const WhichKey: FC<WhichKeyProps> = ({ entries, trail }) => {
  const keys = entries.filter(({ leads }) => !leads);
  const groups = entries.filter(({ leads }) => leads);
  const long = keys.length > LONG_LIST;

  return (
    <div role="status">
      {entries.length > 0 && (
        <div className="which-key" data-popup>
          <Trail trail={trail} />
          {keys.length > 0 && (
            <WhichKeyList label="Next keys" entries={keys} columns={long ? 2 : 1} />
          )}
          {groups.length > 0 && (
            <section>
              <h2>Groups</h2>
              <WhichKeyList label="Groups" entries={groups} columns={long ? 4 : 2} />
            </section>
          )}
          <footer>
            {trail.length > 1 && (
              <span>
                <kbd>⌫</kbd> back
              </span>
            )}
            <span>
              <kbd>esc</kbd> close
            </span>
          </footer>
        </div>
      )}
    </div>
  );
};
