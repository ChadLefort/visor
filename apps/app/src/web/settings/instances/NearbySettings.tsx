import { hostnameOf } from '@visor/shared/network-names';
import type { Nearby } from '@visor/shared/sharing';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { Bone, range, skeleton } from '@visor/ui/Skeleton';
import { type FC, useId, useState } from 'react';

import { useRememberCounts, useRememberedCount } from '../remembered-counts';
import { TextBones } from '../SettingsBones';
import { usePairing, useStartPairing } from './pairing-hooks';
import { PairingDialog } from './PairingDialog';
import { useNearby } from './sharing-hooks';

// Nearby is for linking the owner's other computers, so there's usually one to list.
const USUAL_NEARBY = 1;

const NONE_NEARBY = 'No other Visors on this network';

const NONE_NEARBY_HELP =
  'Turn on Share on this network on the other one. For a Visor somewhere else, use an invite code in Linked instances.';

const ALL_LINKED = 'Every Visor on this network is linked.';

// The Visors as many as were listed last time, or what it said when it listed none, while it looks.
const NearbyBones: FC = () => {
  const count = useRememberedCount('nearby', USUAL_NEARBY);
  const found = useRememberedCount('nearby:found', USUAL_NEARBY);

  if (!count && found)
    return (
      <p className="settings-section-description" {...skeleton('Looking for Visors nearby')}>
        <TextBones text={ALL_LINKED} />
      </p>
    );

  if (!count)
    return (
      <div className="settings-nearby-empty" {...skeleton('Looking for Visors nearby')}>
        <strong>
          <TextBones text={NONE_NEARBY} />
        </strong>
        <span>
          <TextBones text={NONE_NEARBY_HELP} />
        </span>
      </div>
    );

  return (
    <ul className="settings-members" {...skeleton('Looking for Visors nearby')}>
      {range(count).map((index) => (
        <li key={index} className="settings-member">
          <Bone width={20} height={20} className="bone-icon" />
          <span className="settings-member-name">
            <strong>
              <Bone width="30%" />
            </strong>
            <span>
              <Bone width="45%" />
            </span>
          </span>
          <div className="settings-member-actions">
            <Bone width={60} height="var(--control-height)" className="bone-box" />
          </div>
        </li>
      ))}
    </ul>
  );
};

type LinkingProps = {
  instance: Nearby;
  start: ReturnType<typeof useStartPairing>;
  onClose: () => void;
};

const Linking: FC<LinkingProps> = ({ instance, start, onClose }) => {
  const pairing = usePairing();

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
  const nearby = useNearby();
  // A linked Visor already has its row in Linked instances.
  const unlinked = nearby.data?.filter((instance) => !instance.linked);
  const allLinked = Boolean(nearby.data?.length) && unlinked?.length === 0;

  useRememberCounts(
    nearby.data && unlinked && { nearby: unlinked.length, 'nearby:found': nearby.data.length },
  );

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
      {nearby.isPending && <NearbyBones />}
      {nearby.error && <ErrorNotice>{errorText(nearby.error)}</ErrorNotice>}
      {allLinked && <p className="settings-section-description">{ALL_LINKED}</p>}
      {nearby.data?.length === 0 && (
        <div className="settings-nearby-empty">
          <strong>{NONE_NEARBY}</strong>
          <span>{NONE_NEARBY_HELP}</span>
        </div>
      )}
      {Boolean(unlinked?.length) && (
        <ul className="settings-members" data-vim-list>
          {unlinked?.map((instance) => (
            <li key={instance.id} className="settings-member">
              <InstanceBadge {...instance} />
              <span className="settings-member-name">
                <strong>{instance.name}</strong>
                <span>{hostnameOf(instance.url)}</span>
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
