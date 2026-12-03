import { TextAttributes } from '@opentui/core';
import type { RunningProcess } from '@visor/cli-shared/process/process';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { getPortColor } from './kill-process-colors';

type PortTableProps = {
  processes: RunningProcess[];
};

const PortTableHeader = () => {
  const hex = useHex();

  return (
    <box flexDirection="row" paddingBottom={1}>
      <box width={8}>
        <text fg={hex.muted} attributes={TextAttributes.BOLD}>
          PORT
        </text>
      </box>
      <box width={16}>
        <text fg={hex.muted} attributes={TextAttributes.BOLD}>
          PROCESS
        </text>
      </box>
      <box width={10}>
        <text fg={hex.muted} attributes={TextAttributes.BOLD}>
          PID
        </text>
      </box>
      <box flexGrow={1}>
        <text fg={hex.muted} attributes={TextAttributes.BOLD}>
          DETAIL
        </text>
      </box>
    </box>
  );
};

const PortTableRow = ({ process }: { process: RunningProcess }) => {
  const hex = useHex();

  return (
    <box key={`${process.port}-${process.pid}`} flexDirection="row">
      <box width={8}>
        <text fg={getPortColor(hex, process.port)} attributes={TextAttributes.BOLD}>
          {process.port}
        </text>
      </box>
      <box width={16}>
        <text fg={hex.secondary}>{process.process}</text>
      </box>
      <box width={10}>
        <text fg={hex.muted}>{process.pid}</text>
      </box>
      <box flexGrow={1}>
        <text fg={hex.muted}>{process.detail || icons.arrow}</text>
      </box>
    </box>
  );
};

export const PortTable = ({ processes }: PortTableProps) => {
  const hex = useHex();

  if (processes.length === 0) {
    return <text fg={hex.secondary}>No active vite, nest, or node processes found</text>;
  }

  return (
    <box flexDirection="column">
      <PortTableHeader />
      {processes.map((process) => (
        <PortTableRow key={`${process.port}-${process.pid}`} process={process} />
      ))}
    </box>
  );
};
