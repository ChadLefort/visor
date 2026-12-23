import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { Fragment, useEffect, useRef } from 'react';

import { columnWidths, inColumn } from './columns';
import type { DockCell, DockHeading, DockList, DockRow } from './dock-list';
import { dockRows, rowButtons } from './dock-list';

type CellsProps = { cells: readonly DockCell[]; widths?: readonly number[]; selected: boolean };

const Cells = ({ cells, widths, selected }: CellsProps) => {
  const hex = useHex();
  const shown = widths ? cells.slice(0, Math.max(widths.length, 1)) : cells;

  return shown.map(({ text, color = 'secondary', bold, lit }, index) => (
    <span
      key={index}
      fg={lit && selected ? hex.primary : hex[color]}
      attributes={bold ? TextAttributes.BOLD : TextAttributes.NONE}
    >
      {widths && index < shown.length - 1 ? inColumn(text, widths[index] ?? 0) : text}
    </span>
  ));
};

const BUTTON_GAP = 2;

const Buttons = ({ buttons }: { buttons: ReturnType<typeof rowButtons> }) => {
  const hex = useHex();

  return buttons.map(({ label, color, run }) => (
    <text key={label} fg={hex[color]} flexShrink={0} onMouseUp={press(run)}>
      {label}
    </text>
  ));
};

type RowProps = {
  row: DockRow;
  widths: readonly number[];
  selected: boolean;
  onPress: () => void;
};

const Row = ({ row, widths, selected, onPress }: RowProps) => {
  const hex = useHex();
  const { id, mark, cells, end, about } = row;
  const buttons = rowButtons(row);

  return (
    <box
      id={id}
      flexDirection="column"
      flexShrink={0}
      marginLeft={1}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <Line>
          {mark}
          {mark ? '  ' : ''}
          <Cells {...{ cells, widths, selected }} />
        </Line>
        {end && (
          <text flexShrink={0}>
            <Cells cells={end} selected={false} />
          </text>
        )}
        {buttons.length > 0 && (
          <box flexDirection="row" gap={BUTTON_GAP} flexShrink={0}>
            <Buttons buttons={buttons} />
          </box>
        )}
      </box>
      {about && (
        <Line fg={hex[about.color ?? 'muted']} paddingLeft={3}>
          {about.text}
        </Line>
      )}
    </box>
  );
};

const Heading = ({ heading, detail }: DockHeading) => {
  const hex = useHex();

  return (
    <text fg={hex.secondary} paddingLeft={2} flexShrink={0}>
      {heading}
      <span fg={hex.muted}>{` · ${detail}`}</span>
    </text>
  );
};

const PADDING = 7;
const MARK = 3;

const cellRoom = (rows: readonly DockRow[], width: number) => {
  const ends = rows.map(
    (row) =>
      (row.end ?? []).reduce((sum, { text }) => sum + Bun.stringWidth(text), 0) +
      rowButtons(row).reduce((sum, { label }) => sum + Bun.stringWidth(label) + BUTTON_GAP, 0),
  );

  return (
    width -
    PADDING -
    (rows.some(({ mark }) => mark !== undefined) ? MARK : 0) -
    Math.max(0, ...ends)
  );
};

type DockRowsProps = {
  list: DockList;
  selected?: string;
  shown: number;
  width: number;
  onPress: (row: DockRow) => void;
};

export const DockRows = ({ list, selected, shown, width, onPress }: DockRowsProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const rows = dockRows(list);
  const lines = list.rows.length + rows.filter(({ about }) => about).length;

  const widths = columnWidths(
    rows.map(({ cells }) => cells.map(({ text }) => text)),
    cellRoom(rows, width),
  );

  useEffect(() => {
    if (selected) box.current?.scrollChildIntoView(selected);
  }, [selected]);

  return (
    <scrollbox
      ref={box}
      height={Math.min(shown, lines)}
      flexShrink={0}
      focusable={false}
      verticalScrollbarOptions={{ ...scrollbar(hex), visible: lines > shown }}
    >
      {list.rows.map((row) => (
        <Fragment key={'id' in row ? row.id : row.heading}>
          {'id' in row ? (
            <Row
              row={row}
              widths={widths}
              selected={row.id === selected}
              onPress={() => onPress(row)}
            />
          ) : (
            <Heading {...row} />
          )}
        </Fragment>
      ))}
    </scrollbox>
  );
};
