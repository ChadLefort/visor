import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Ticket } from '@visor/shared/chats/ticket';
import { runTitle } from '@visor/shared/workflow/runs';
import type { ReactNode } from 'react';

import { RunMark } from '../runs/RunMark';
import { ChatMark } from './ChatRow';

type RunRowProps = {
  id?: string;
  title: string;
  mark: ReactNode;
  last: boolean;
  current?: boolean;
  selected?: boolean;
  onOpen?: () => void;
};

const RunRow = ({ id, title, mark, last, current, selected, onOpen }: RunRowProps) => {
  const hex = useHex();

  return (
    <box
      id={id}
      flexShrink={0}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={onOpen && press(onOpen)}
    >
      <Line fg={selected || current ? hex.primary : hex.secondary}>
        <span fg={hex.border}>{last ? '└ ' : '├ '}</span>
        {mark}
        {`  ${title}`}
      </Line>
    </box>
  );
};

type RunRowsProps = {
  ticket: Ticket;
  runs: readonly Ticket[];
  current?: string;
  selected?: string;
  rowId: (key: string) => string;
  onOpen: (key: string) => void;
};

export const RunRows = ({ ticket, runs, current, selected, rowId, onOpen }: RunRowsProps) => {
  const elsewhere = ticket.runs ?? [];
  const last = runs.length + elsewhere.length - 1;

  return (
    <>
      {runs.map((run, index) => (
        <RunRow
          key={run.key}
          id={rowId(run.key)}
          title={run.summary}
          mark={run.runOf?.state ? <RunMark state={run.runOf.state} /> : <ChatMark ticket={run} />}
          last={index === last}
          current={run.key === current}
          selected={run.key === selected}
          onOpen={() => onOpen(run.key)}
        />
      ))}
      {elsewhere.map((run, index) => (
        <RunRow
          key={run.key}
          title={runTitle(run)}
          mark={<RunMark state={run.state} />}
          last={runs.length + index === last}
        />
      ))}
    </>
  );
};
