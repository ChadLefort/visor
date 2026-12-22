import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import type { PanelRow } from '../details/PanelList';
import type { ChatState } from '../screen/store';

const LABEL_WIDTH = 13;

export const Aside = ({ children }: { children: ReactNode }) => (
  <text fg={useHex().muted} flexShrink={0} wrapMode="none">
    {children}
  </text>
);

type FactProps = { label: string; value: ReactNode };

const Fact = ({ label, value }: FactProps) => {
  const hex = useHex();

  return (
    <Line>
      <span fg={hex.muted}>{`${label} `.padEnd(LABEL_WIDTH)}</span>
      <span fg={hex.text}>{value}</span>
    </Line>
  );
};

type FactOptions = { id?: string; end?: string; run?: () => void };

export const fact = (
  label: string,
  value: ReactNode,
  { id = label, end, run }: FactOptions = {},
): PanelRow => ({
  id,
  start: <Fact label={label} value={value} />,
  end: end && <Aside>{end}</Aside>,
  run,
});

type EntryProps = {
  mark?: ReactNode;
  title: string;
  color?: CliColor;
  end?: ReactNode;
  under?: ReactNode;
  notes?: readonly string[];
};

export const Entry = ({ mark, title, color = 'text', end, under, notes = [] }: EntryProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <box flexDirection="row" justifyContent="space-between" gap={1}>
        <box flexDirection="row" gap={2} flexShrink={1}>
          {mark !== undefined && <text flexShrink={0}>{mark}</text>}
          <text fg={hex[color]} flexShrink={1} wrapMode="word">
            {title}
          </text>
        </box>
        {end}
      </box>
      {under && <box paddingLeft={mark === undefined ? 0 : 3}>{under}</box>}
      {notes.map((note) => (
        <text key={note} fg={hex.muted} wrapMode="word" paddingLeft={mark === undefined ? 0 : 3}>
          {note}
        </text>
      ))}
    </box>
  );
};

export type Section = {
  id: string;
  title: string;
  count?: string;
  closed?: boolean;
  rows: readonly PanelRow[];
};

type HeadingProps = Pick<Section, 'title' | 'count'> & { open: boolean };

const Heading = ({ title, count, open }: HeadingProps) => {
  const hex = useHex();

  return (
    <Line fg={hex.blue}>
      {`${open ? '▾' : '▸'} ${title}`}
      <span fg={hex.muted}>{count && `  ${count}`}</span>
    </Line>
  );
};

export const sectionRows = (
  { folds, fold }: Pick<ChatState, 'folds' | 'fold'>,
  { id, title, count, closed = false, rows }: Section,
): PanelRow[] => {
  if (!rows.length) return [];

  const key = `details-${id}`;
  const open = folds[key] ?? !closed;

  return [
    {
      id: key,
      spaced: true,
      start: <Heading title={title} count={count} open={open} />,
      run: () => fold({ [key]: !open }),
    },
    ...(open ? rows : []),
  ];
};
