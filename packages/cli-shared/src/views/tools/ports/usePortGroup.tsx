import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import type { Port } from '@visor/cli-shared/features/ports/ports';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { usePorts } from './usePorts';

const PortFacts = ({ command, pid, folder }: Port) => (
  <box flexDirection="column" paddingX={1}>
    {command && <Says text={command} />}
    <Says text={`Process ${pid}`} />
    {folder && <Says text={folder} />}
  </box>
);

const saying = (ports: readonly Port[] | undefined, error: Error | null) => {
  if (error) return { text: `${error.message}. Visor finds ports with lsof.`, failed: true };

  if (!ports) return { text: 'Looking for dev servers...' };

  return ports.length ? undefined : { text: 'No dev servers are running.' };
};

export const usePortGroup = () => {
  const hex = useHex();
  const { ports, error, refresh, askToStop } = usePorts();

  const row = (port: Port): PageRow => ({
    id: `port ${port.port}`,
    start: (
      <RowName
        icon={icons.plug}
        color={hex.info}
        label={String(port.port)}
        rest={[port.process, port.checkout].filter(Boolean).join(', ')}
      />
    ),
    end: port.startedAt && <Says text={`Started ${relativeTime(port.startedAt)}`} />,
    inside: <PortFacts {...port} />,
    moves: [
      {
        key: 'x',
        label: 'Free port',
        run: () => askToStop(port, `Free port ${port.port}?`),
      },
    ],
  });

  const group: RowGroup = {
    id: 'ports',
    label: 'Ports in use',
    icon: icons.plug,
    iconColor: 'info',
    note: ports?.length ? String(ports.length) : undefined,
    says: saying(ports, error),
    rows: (ports ?? []).map(row),
  };

  return { group, refresh };
};
