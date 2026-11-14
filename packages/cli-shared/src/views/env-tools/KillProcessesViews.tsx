import { TextAttributes } from '@opentui/core';
import { selectionColor, usePaneFocused } from '@visor/cli-shared/app/focus';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { useHex } from '@visor/cli-shared/theme/colors';

import { getPortColor } from './kill-process-colors';
import type { KillableProcess, KillProcessResult } from './kill-processes/types';

// Focused card styling branches are local presentation details
// fallow-ignore-next-line complexity
const KillProcessListItem = ({
  port,
  process,
  pid,
  detail,
  isFocused,
}: {
  port: number;
  process: string;
  pid: number;
  detail: string;
  isFocused: boolean;
}) => {
  const hex = useHex();

  const active = usePaneFocused();

  return (
    <box
      flexDirection="column"
      flexGrow={1}
      borderStyle="rounded"
      borderColor={isFocused ? selectionColor(hex, active) : hex.borderMuted}
      backgroundColor={isFocused && active ? hex.focusBg : undefined}
      paddingX={1}
    >
      <box flexDirection="row" gap={2}>
        <text fg={getPortColor(hex, port)} attributes={TextAttributes.BOLD}>
          :{port}
        </text>
        <text fg={isFocused ? hex.text : hex.secondary} attributes={TextAttributes.BOLD}>
          {process}
        </text>
      </box>
      <box flexDirection="row" gap={2}>
        <text fg={hex.muted}>PID: {pid}</text>
        {detail ? <text fg={hex.muted}>{detail}</text> : null}
      </box>
    </box>
  );
};

export const KillProcessesSelectStep = ({
  processes,
  onBack,
  onSelect,
}: {
  processes: KillableProcess[];
  onBack: () => void;
  onSelect: (pid: number) => void;
}) => {
  const hex = useHex();

  if (processes.length === 0) {
    return (
      <box flexDirection="column" gap={1}>
        <text fg={hex.secondary}>No active node processes found to kill</text>
      </box>
    );
  }

  const items = processes.map((process, index) => ({
    label: `${process.port} ${process.process} ${process.pid} ${process.detail}`,
    value: `${process.pid}:${index}`,
    renderLabel: (isFocused: boolean) => (
      <KillProcessListItem
        port={process.port}
        process={process.process}
        pid={process.pid}
        detail={process.detail}
        isFocused={isFocused}
      />
    ),
  }));

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <FuzzySelect
        onBack={onBack}
        items={items}
        hideArrow
        onSelect={(value) => {
          onSelect(Number.parseInt(value.split(':')[0] ?? '', 10));
        }}
        placeholder="Filter processes..."
      />
    </box>
  );
};

export const KillProcessesConfirm = ({
  selectedPid,
  onConfirm,
  onCancel,
}: {
  selectedPid: number;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <Confirm message={`Kill process ${selectedPid}?`} onConfirm={onConfirm} onCancel={onCancel} />
);

// Success/error result rendering is clearer inline
// fallow-ignore-next-line complexity
export const KillProcessesResult = ({
  selectedPid,
  result,
}: {
  selectedPid: number;
  result: KillProcessResult;
}) => (
  <box flexDirection="column" gap={1}>
    {result?.ok ? (
      <SuccessMessage message={`${result.data.method} process ${selectedPid}`} />
    ) : (
      <ErrorMessage
        message={result?.error ?? `Failed to kill process ${selectedPid}`}
        hint="Process may have already exited"
      />
    )}
  </box>
);
