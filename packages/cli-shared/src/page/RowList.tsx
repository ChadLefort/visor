import type { ScrollBoxRenderable } from '@opentui/core';
import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { press } from '@visor/cli-shared/components/press';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { STEPS } from '@visor/cli-shared/navigation/moves';
import { moveToStop } from '@visor/cli-shared/navigation/next-stop';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { usePopupOpen } from '@visor/cli-shared/popup/page-popups';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';

import { usePagePane } from './page-pane';
import { isStop, opens, shownRows } from './rows';
import type { PageRow, ShownRow } from './rows';
import { usePage, usePageStore, usePaneKeys } from './store';

const INDENT = 3;
const HOVERED = 0.6;

const targetId = (id: string) => `page-row-${id}`;

type RowProps = { shown: ShownRow; lit: boolean; chosen: boolean; onPress: () => void };

const Row = ({ shown, lit, chosen, onPress }: RowProps) => {
  const hex = useHex();
  const [over, setOver] = useState(false);
  const { row, depth, folds, open } = shown;
  const stop = isStop(shown);
  const soft = over || chosen ? mix(hex.panel, hex.focusBg, HOVERED) : undefined;

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      marginTop={row.spaced ? 1 : 0}
      marginLeft={depth * INDENT}
    >
      <box
        id={targetId(row.id)}
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        paddingX={1}
        backgroundColor={lit ? hex.focusBg : soft}
        onMouseUp={stop ? press(onPress) : undefined}
        onMouseOver={stop ? () => setOver(true) : undefined}
        onMouseOut={stop ? () => setOver(false) : undefined}
      >
        {row.start}
        {(row.end || folds) && (
          <box flexDirection="row" gap={2} flexShrink={0}>
            {row.end}
            {folds && <text fg={hex.muted}>{open ? '▾' : '▸'}</text>}
          </box>
        )}
      </box>
      {open && row.inside && (
        <box flexDirection="column" flexShrink={0} marginLeft={INDENT}>
          {row.inside}
        </box>
      )}
    </box>
  );
};

const runLabel = ({ folds, open }: ShownRow) => (folds && open ? 'Close' : 'Open');

type RowKeysOptions = {
  name: string;
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly ShownRow[];
  lit?: ShownRow;
  enter?: string;
  extra?: readonly PaneMove[];
  acts?: readonly PaneMove[];
  onRun: (shown: ShownRow) => void;
};

const useRowKeys = (options: RowKeysOptions) => {
  const { name, box, stops, lit, enter, extra = [], acts = [], onRun } = options;
  const { pick } = usePageStore().getState();

  const step = (by: 1 | -1) => {
    if (!box.current) return;

    const next = moveToStop(box.current, {
      stops: stops.map(({ row }) => targetId(row.id)),
      current: lit && targetId(lit.row.id),
      by,
    });

    const found = stops.find(({ row }) => targetId(row.id) === next);

    if (found) pick(name, found.row.id);
  };

  const scrolls = scrollKeys(box);

  const ends: Record<string, () => void> = {
    g: () => {
      const first = stops[0];

      if (first) pick(name, first.row.id);

      scrolls.g?.();
    },
    G: () => {
      const last = stops.at(-1);

      if (last) pick(name, last.row.id);

      scrolls.G?.();
    },
  };

  const moves: Record<string, () => void> = {
    ...scrolls,
    ...ends,
    ...(stops.length
      ? { j: () => step(1), down: () => step(1), k: () => step(-1), up: () => step(-1) }
      : {}),
  };

  const here: PaneMove[] = [
    ...(stops.length ? [STEPS] : []),
    ...(lit && opens(lit)
      ? [{ key: 'enter', label: enter ?? runLabel(lit), run: () => onRun(lit) }]
      : []),
    ...extra,
    ...(lit?.moves ?? []),
  ];

  const takeKey = (key: string) => {
    moves[key]?.();

    return Object.hasOwn(moves, key);
  };

  usePaneKeys({ here, acts, press: takeKey });
};

type RowListProps = Pick<RowKeysOptions, 'name' | 'enter' | 'extra' | 'acts'> & {
  start?: string;
  rows: readonly PageRow[];
};

export const RowList = ({ name, start, rows, enter, extra, acts }: RowListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { focus, pick, fold } = usePageStore().getState();
  const folds = usePage((state) => state.folds);
  const picked = usePage((state) => state.picks[name]) ?? start;
  const { pane, focused } = usePagePane();
  const railAway = usePaneFocused();
  const popup = usePopupOpen();
  const active = focused && railAway && !popup;
  const foldId = (id: string) => `${name} ${id}`;
  const shown = shownRows(rows, (id) => folds[foldId(id)]);
  const stops = shown.filter(isStop);
  const lit = stops.find(({ row }) => row.id === picked) ?? stops[0];
  const litId = lit && targetId(lit.row.id);

  const run = ({ row, folds: canFold, open }: ShownRow) => {
    if (canFold) fold(foldId(row.id), !open);
    else row.run?.();
  };

  useRowKeys({ name, box, stops, lit, enter, extra, acts, onRun: run });

  useEffect(() => {
    if (litId) box.current?.scrollChildIntoView(litId);
  }, [litId]);

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      {shown.map((each) => {
        const { row } = each;
        const isLit = each === lit;

        return (
          <Row
            key={row.id}
            shown={each}
            lit={isLit && active}
            chosen={isLit && pane === 'list'}
            onPress={() => {
              focus(pane);
              pick(name, row.id);

              if (row.press) row.press();
              else run(each);
            }}
          />
        );
      })}
    </scrollbox>
  );
};
