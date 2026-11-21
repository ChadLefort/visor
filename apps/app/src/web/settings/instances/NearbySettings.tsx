import type { Nearby } from '@visor/shared/sharing';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type FC, useId, useState } from 'react';

import { usePairing, useStartPairing } from './pairing-hooks';
import { PairingDialog } from './PairingDialog';
import { useNearby, useSharing } from './sharing-hooks';

const hostOf = (url: string) => new URL(url).host.replace(/:3141$/, '');

type LinkingProps = {
  instance: Nearby;
  start: ReturnType<typeof useStartPairing>;
  onClose: () => void;
};

// Linking with one: the code dialog, read again while the other side answers.
const Linking: FC<LinkingProps> = ({ instance, start, onClose }) => {
  const pairing = usePairing(true);

  const side =
    start.data?.outgoing && pairing.data?.outgoing?.id === start.data.outgoing.id
      ? pairing.data.outgoing
      : start.data?.outgoing;

  return (
    <PairingDialog
      side={side}
      asked
      pending={
        start.error ? (
          <ErrorNotice>{errorText(start.error)}</ErrorNotice>
        ) : (
          <p>Asking {instance.name}…</p>
        )
      }
      onClose={onClose}
    />
  );
};

/** Other Visors sharing on this network, inside Instances, each one a Link away. */
export const NearbySettings: FC = () => {
  const title = useId();
  const [linking, setLinking] = useState<Nearby>();
  const start = useStartPairing();
  // Only a backend that can share looks for others; a development server shows nothing.
  const available = useSharing().data?.available === true;
  const nearby = useNearby(available);
  // A linked Visor already has its row in Linked instances.
  const unlinked = nearby.data?.filter((instance) => !instance.linked);
  const allLinked = Boolean(nearby.data?.length) && unlinked?.length === 0;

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
      {allLinked && (
        <p className="settings-section-description">Every Visor on this network is linked.</p>
      )}
      {nearby.data?.length === 0 && (
        <div className="settings-nearby-empty">
          <strong>No other Visors on this network</strong>
          <span>
            Turn on Share on this network on the other one. For a Visor somewhere else, use an
            invite code in Linked instances.
          </span>
        </div>
      )}
      {Boolean(unlinked?.length) && (
        <ul className="settings-members" data-vim-list>
          {unlinked?.map((instance) => (
            <li key={instance.id} className="settings-member">
              <InstanceBadge {...instance} />
              <span className="settings-member-name">
                <strong>{instance.name}</strong>
                <span>{hostOf(instance.url)}</span>
              </span>
              <div className="settings-member-actions">
                <Button
                  className="button"
                  onPress={() => {
                    setLinking(instance);
                    start.reset();
                    start.mutate(instance.id);
                  }}
                  aria-label={`Link ${instance.name}`}
                >
                  Link
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {linking && (
        <Linking
          key={linking.id}
          instance={linking}
          start={start}
          onClose={() => setLinking(undefined)}
        />
      )}
    </section>
  );
};
