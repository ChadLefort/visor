import { HELP_LINKS } from '@visor/shared/help/help-links';
import type { FC } from 'react';
import { Link } from 'react-aria-components';

import { HELP_ICONS } from './help-icons';

export const HelpSettings: FC = () => (
  <fieldset className="settings-section">
    <legend>Help</legend>
    <div className="settings-actions">
      {HELP_LINKS.map(({ id, label, url }) => {
        const Icon = HELP_ICONS[id];

        return (
          <Link
            key={id}
            className="button button-secondary"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            data-setting-id={`help.${id}`}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </div>
  </fieldset>
);
