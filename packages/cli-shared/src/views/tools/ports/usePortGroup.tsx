import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import type { Port } from '@visor/cli-shared/features/ports/ports';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { resultData } from '@visor/cli-shared/result';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const PORTS_KEY = ['ports'];

const stopping = ({ port, pid, process, checkout }: Port, ports: readonly Port[]) => {
  const others = ports.filter((other) => other.pid === pid && other.port !== port);
  const where = checkout ? ` in ${checkout}` : '';

  const also = others.length
    ? ` It also uses ${others.map((other) => other.port).join(', ')}.`
    : '';

  return `This stops ${process}${where}, process ${pid}.${also}`;
};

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
  const { tools, config } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const queries = useQueryClient();
  const matchers = config.process_matchers;

  const { data: ports, error } = useQuery({
    queryKey: [...PORTS_KEY, matchers],
    queryFn: () => tools.ports(matchers),
  });

  const refresh = () => queries.invalidateQueries({ queryKey: PORTS_KEY });

  const free = (port: Port) =>
    run(async () => {
      const freed = await tools.freePort(matchers, port);

      await refresh();
      resultData(freed);
      toast(`Port ${port.port} is free`);
    });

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
        run: () =>
          showPopup(
            <Ask
              title={`Free port ${port.port}?`}
              body={stopping(port, ports ?? [])}
              yes="Stop it"
              danger
              onYes={() => free(port)}
            />,
          ),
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
