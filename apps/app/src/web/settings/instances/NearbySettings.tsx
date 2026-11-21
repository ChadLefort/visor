import type { Nearby } from '@visor/shared/sharing';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type FC, useId } from 'react';

import { useNearby, useSharing } from './sharing-hooks';

type NearbySettingsProps = {
  /** Starts linking with one; without it, Nearby only lists them. */
  onLink?: (instance: Nearby) => void;
};

const hostOf = (url: string) => new URL(url).host.replace(/:3141$/, '');

/** Other Visors sharing on this network, inside Instances, each one a Link away. */
export const NearbySettings: FC<NearbySettingsProps> = ({ onLink }) => {
  const title = useId();
  // Only a backend that can share looks for others; a development server shows nothing.
  const available = useSharing().data?.available === true;
  const nearby = useNearby(available);

  if (!available) return null;

  return (
    <section
      className="settings-subsection"
      id="nearby"
      data-setting-id="instances.nearby"
      aria-labelledby={title}
    >
      <h3 id={title}>Nearby</h3>
      <p className="settings-section-description">
        Visors sharing on this network. Linking one shares your profile and preferences with it.
      </p>
      {nearby.error && <ErrorNotice>{errorText(nearby.error)}</ErrorNotice>}
      {nearby.data?.length === 0 && (
        <div className="settings-nearby-empty">
          <strong>No other Visors on this network</strong>
          <span>
            Turn on Share on this network on the other one. For a Visor somewhere else, use an
            invite code in Linked instances.
          </span>
        </div>
      )}
      {Boolean(nearby.data?.length) && (
        <ul className="settings-members" data-vim-list>
          {nearby.data?.map((instance) => (
            <li key={instance.id} className="settings-member">
              <InstanceBadge {...instance} />
              <span className="settings-member-name">
                <strong>{instance.name}</strong>
                <span>{hostOf(instance.url)}</span>
              </span>
              <div className="settings-member-actions">
                {instance.linked ? (
                  <span className="settings-nearby-linked">Linked</span>
                ) : (
                  onLink && (
                    <Button
                      className="button"
                      onPress={() => onLink(instance)}
                      aria-label={`Link ${instance.name}`}
                    >
                      Link
                    </Button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
