import { NEARBY_WORDS, withName } from '@visor/shared/link/link-words';
import { PAIRING_WORDS } from '@visor/shared/link/pairing';
import { shortFingerprint } from '@visor/shared/sharing/certificates';
import { hostnameOf } from '@visor/shared/sharing/network-names';
import { nearbyKey } from '@visor/shared/sharing/sharing';
import type { Nearby } from '@visor/shared/sharing/sharing';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { skeleton } from '@visor/ui/feedback/Skeleton';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { useId, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useRememberCounts, useRememberedCount } from '../remembered-counts';
import { TextBones } from '../SettingsBones';
import { INSTANCE_COUNT_KEYS } from './count-keys';
import { MemberBones } from './LinkSkeleton';
import { usePairing, useStartPairing } from './pairing-hooks';
import { PairingDialog } from './PairingDialog';
import { useNearby } from './sharing-hooks';

const USUAL_NEARBY = 1;

const USUAL_ADDRESS = 'visor-name.local · certificate 0000 0000 0000 0000';

const NearbyBones: FC = () => {
  const count = useRememberedCount(INSTANCE_COUNT_KEYS.nearby, USUAL_NEARBY);
  const found = useRememberedCount(INSTANCE_COUNT_KEYS.nearbyFound, USUAL_NEARBY);

  if (!count && found) {
    return (
      <p className="settings-section-description" {...skeleton('Looking for Visors nearby')}>
        <TextBones text={NEARBY_WORDS.allLinked} />
      </p>
    );
  }

  if (!count) {
    return (
      <div className="settings-nearby-empty" {...skeleton('Looking for Visors nearby')}>
        <strong>
          <TextBones text={NEARBY_WORDS.none} />
        </strong>
        <span>
          <TextBones text={NEARBY_WORDS.noneHelp} />
        </span>
      </div>
    );
  }

  return <MemberBones count={count} label="Looking for Visors nearby" detail={USUAL_ADDRESS} />;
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
          <p>{withName(PAIRING_WORDS.asking, instance.name)}</p>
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
      <h3 id={title}>{NEARBY_WORDS.title}</h3>
      <p className="settings-section-description">{NEARBY_WORDS.about}</p>
      {nearby.isPending && <NearbyBones />}
      {nearby.error && <ErrorNotice>{errorText(nearby.error)}</ErrorNotice>}
      {allLinked && <p className="settings-section-description">{NEARBY_WORDS.allLinked}</p>}
      {nearby.data?.length === 0 && (
        <div className="settings-nearby-empty">
          <strong>{NEARBY_WORDS.none}</strong>
          <span>{NEARBY_WORDS.noneHelp}</span>
        </div>
      )}
      {Boolean(unlinked?.length) && (
        <ul className="settings-members" data-vim-list>
          {unlinked?.map((instance) => (
            <li key={nearbyKey(instance)} className="settings-member">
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
                  {NEARBY_WORDS.link}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {linking && (
        <Linking
          key={nearbyKey(linking)}
          instance={linking}
          start={start}
          onClose={() => setLinking(undefined)}
        />
      )}
    </section>
  );
};
