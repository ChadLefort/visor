import { Line } from '@visor/cli-shared/components/Line';
import { press, rightPress } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Ticket } from '@visor/shared/chats/ticket';
import { runTitle } from '@visor/shared/workflow/runs';
import type { ReactNode } from 'react';

import { ChatMark, PickedMark } from '../needs/ChatMark';
import { RunMark } from '../runs/RunMark';
import { RowMenu } from './ListRow';
import { rowId } from './useChatList';

type RunRowProps = {
  id?: string;
  title: string;
  mark: ReactNode;
  last: boolean;
  current?: boolean;
  selected?: boolean;
  onOpen?: () => void;
  onMenu?: () => void;
};

const RunRow = (props: RunRowProps) => {
  const { id, title, mark, last, current, selected, onOpen, onMenu } = props;
  const hex = useHex();

  return (
    <box
      id={id}
      flexDirection="row"
      justifyContent="space-between"
      flexShrink={0}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseDown={onMenu && rightPress(onMenu)}
      onMouseUp={onOpen && press(onOpen)}
    >
      <Line fg={selected || current ? hex.primary : hex.secondary}>
        <span fg={hex.border}>{last ? '└ ' : '├ '}</span>
        {mark}
        {`  ${title}`}
      </Line>
      {onMenu && (selected || current) && <RowMenu onPress={onMenu} />}
    </box>
  );
};

type RunRowsProps = {
  ticket: Ticket;
  picked: readonly string[];
  runs: readonly Ticket[];
  current?: string;
  selected?: string;
  onOpen: (key: string) => void;
  onMenu: (key: string) => void;
};

export const RunRows = (props: RunRowsProps) => {
  const { ticket, runs, picked, current, selected, onOpen, onMenu } = props;
  const elsewhere = ticket.runs ?? [];
  const last = runs.length + elsewhere.length - 1;

  const markOf = (run: Ticket) => {
    if (picked.includes(run.key)) return <PickedMark />;

    return run.runOf?.state ? <RunMark state={run.runOf.state} /> : <ChatMark ticket={run} />;
  };

  return (
    <>
      {runs.map((run, index) => (
        <RunRow
          key={run.key}
          id={rowId(run.key)}
          title={run.summary}
          mark={markOf(run)}
          last={index === last}
          current={run.key === current}
          selected={run.key === selected}
          onOpen={() => onOpen(run.key)}
          onMenu={() => onMenu(run.key)}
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
