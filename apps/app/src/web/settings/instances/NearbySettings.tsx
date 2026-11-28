import { shortFingerprint } from '@visor/shared/certificates';
import { hostnameOf } from '@visor/shared/network-names';
import type { Nearby } from '@visor/shared/sharing';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { skeleton } from '@visor/ui/Skeleton';
import { type FC, useId, useState } from 'react';

import { useRememberCounts, useRememberedCount } from '../remembered-counts';
import { TextBones } from '../SettingsBones';
import { INSTANCE_COUNT_KEYS } from './count-keys';
import { MemberBones } from './LinkSkeleton';
import { usePairing, useReadyToLink, useStartPairing } from './pairing-hooks';
import { PairingDialog } from './PairingDialog';
import { useNearby } from './sharing-hooks';

const USUAL_NEARBY = 1;

const NONE_NEARBY = 'No other Visors on this network';

const NONE_NEARBY_HELP =
  'Turn on Share on this network on the other one. For a Visor somewhere else, use an invite code in Linked instances.';

const ALL_LINKED = 'Every Visor on this network is linked.';

// Anything on the network can advertise any name or id, so a row is told apart by all it pins.
const rowKey = ({ id, ca, url, local }: Nearby) => `${id} ${ca} ${url} ${local ?? ''}`;

const NearbyBones: FC = () => {
  const count = useRememberedCount(INSTANCE_COUNT_KEYS.nearby, USUAL_NEARBY);
  const found = useRememberedCount(INSTANCE_COUNT_KEYS.nearbyFound, USUAL_NEARBY);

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

  return <MemberBones count={count} label="Looking for Visors nearby" />;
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

export const NearbySettings: FC = () => {
  const title = useId();
  const [linking, setLinking] = useState<Nearby>();
  const start = useStartPairing();
  const nearby = useNearby();

  useReadyToLink();

  const unlinked = nearby.data?.filter((instance) => !instance.linked);
  const allLinked = Boolean(nearby.data?.length) && unlinked?.length === 0;

  useRememberCounts(
    nearby.data &&
      unlinked && {
        [INSTANCE_COUNT_KEYS.nearby]: unlinked.length,
        [INSTANCE_COUNT_KEYS.nearbyFound]: nearby.data.length,
      },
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
        Visors sharing on this network. Linking one shares your profile and preferences with it, so
        check its address and certificate against what that Visor shows under Share on this network.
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
            <li key={rowKey(instance)} className="settings-member">
              <InstanceBadge {...instance} />
              <span className="settings-member-name">
                <strong>{instance.name}</strong>
                <span>
                  {hostnameOf(instance.url)}
                  {instance.local && ` (${hostnameOf(instance.local)})`} · certificate{' '}
                  {shortFingerprint(instance.ca)}
                </span>
              </span>
              <div className="settings-member-actions">
                <Button
                  className="button"
                  onPress={() => {
                    setLinking(instance);
                    start.reset();
                    start.mutate(instance);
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
          key={rowKey(linking)}
          instance={linking}
          start={start}
          onClose={() => setLinking(undefined)}
        />
      )}
    </section>
  );
};
