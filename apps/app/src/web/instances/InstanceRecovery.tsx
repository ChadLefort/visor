import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { StartupLoading } from '@visor/ui/ui';
import { type FC, useState } from 'react';

import { resumeInstance, showInstance } from './frame';
import { resumePage } from './recovery';
import { switchInstance, useInstanceAvailability } from './useInstances';

type InstanceRecoveryProps = { url: string; page: string; loading: boolean };

const OtherInstances: FC<{
  url: string;
  availability: ReturnType<typeof useInstanceAvailability>;
  onOpen: (url: string) => void;
}> = ({ url, availability, onOpen }) => (
  <ul>
    {availability.listed
      .filter((item) => item.url !== url && !item.current)
      .map((item) => {
        const reachable = availability.instances.some((candidate) => candidate.url === item.url);

        return (
          <li key={item.url}>
            <Button
              className="button button-quiet"
              isDisabled={!reachable}
              onPress={() => onOpen(item.url)}
            >
              {item.name} · {reachable ? 'Reachable' : 'Not reachable'}
            </Button>
          </li>
        );
      })}
  </ul>
);

export const InstanceRecovery: FC<InstanceRecoveryProps> = ({ url, page, loading }) => {
  const availability = useInstanceAvailability();
  const [error, setError] = useState('');
  const name = availability.listed.find((item) => item.url === url)?.name ?? new URL(url).host;

  const open = async (target: string) => {
    setError('');

    if (!(await switchInstance(target)))
      setError('That instance did not respond. Try another or retry.');
  };

  // This is a switch, not a launch, so the other instance loads without the mascot.
  if (loading) return <StartupLoading label={`Connecting to ${name}`} quiet />;

  return (
    <section className="instance-recovery" aria-label="Instance connection">
      <div className="instance-recovery-card">
        <h1>{name} is not responding</h1>
        <p role="status">The server may be offline, asleep or unreachable from this network.</p>
        <p>Your conversation stays on its original instance. Retry returns to the same page.</p>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <div className="instance-connection-actions">
          <Button
            className="button button-primary"
            onPress={() => resumeInstance(url, resumePage(page))}
          >
            Retry this instance
          </Button>
          <Button className="button button-secondary" onPress={() => showInstance(null)}>
            Return to home instance
          </Button>
        </div>
        <OtherInstances
          url={url}
          availability={availability}
          onOpen={(target) => void open(target)}
        />
        <Button
          className="button button-quiet"
          isDisabled={availability.checking}
          onPress={() => availability.retry()}
        >
          Check instances again
        </Button>
      </div>
    </section>
  );
};
