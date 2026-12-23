import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import type { Port } from '@visor/cli-shared/features/ports/ports';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { resultData } from '@visor/cli-shared/result';

const PORTS_KEY = ['ports'];

const alsoUsedBy = ({ port, pid }: Port, ports: readonly Port[]) => {
  const others = ports.filter((other) => other.pid === pid && other.port !== port);

  return others.length ? ` It also uses ${others.map((other) => other.port).join(', ')}.` : '';
};

export const usePorts = () => {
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

  const alsoUses = (port: Port) => alsoUsedBy(port, ports ?? []);

  const free = async (port: Port) => {
    const freed = await tools.freePort(matchers, port);

    await refresh();
    resultData(freed);
  };

  const stop = (port: Port) =>
    run(async () => {
      await free(port);
      toast(`Port ${port.port} is free`);
    });

  const askToStop = (port: Port, title: string) => {
    const where = port.checkout ? ` in ${port.checkout}` : '';

    showPopup(
      <Ask
        title={title}
        body={`This stops ${port.process}${where}, process ${port.pid}.${alsoUses(port)}`}
        yes="Stop it"
        danger
        onYes={() => stop(port)}
      />,
    );
  };

  return { ports, error, refresh, alsoUses, free, stop, askToStop };
};
