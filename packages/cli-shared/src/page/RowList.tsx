import type { ScrollBoxRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { SCROLLS, STEPS } from '@visor/cli-shared/navigation/moves';
import { moveToStop } from '@visor/cli-shared/navigation/next-stop';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { useHover, useSoftFill } from '@visor/cli-shared/theme/useHover';
import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

import { usePagePane } from './page-pane';
import { INDENT, isStop, opens, shownRows } from './rows';
import type { PageRow, ShownRow } from './rows';
import { useLitId, usePage, usePageStore, usePaneKeys, useTakeFocus } from './store';
import { useActive } from './useActive';

const targetId = (id: string) => `page-row-${id}`;

type RowProps = {
  shown: ShownRow;
  first: boolean;
  lit: boolean;
  chosen: boolean;
  onPress: () => void;
  onFold: () => void;
};

const Row = ({ shown, first, lit, chosen, onPress, onFold }: RowProps) => {
  const hex = useHex();
  const { fill, ...hover } = useHover();
  const soft = useSoftFill();
  const { row, depth, folds, open } = shown;
  const stop = isStop(shown);

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      marginTop={first ? 0 : row.gap}
      marginLeft={depth * INDENT}
    >
      <box
        id={targetId(row.id)}
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        paddingX={1}
        backgroundColor={lit ? hex.focusBg : chosen ? soft : fill}
        onMouseUp={stop ? press(onPress) : undefined}
        {...(stop && hover)}
      >
        {row.start}
        {(row.end || folds) && (
          <box
            flexDirection="row"
            gap={2}
            flexShrink={0}
            onMouseUp={folds && row.run ? press(onFold) : undefined}
          >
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

const foldsOnRun = ({ row, folds }: ShownRow) => folds && row.run === undefined;

const runLabel = (shown: ShownRow) =>
  shown.row.does ?? (foldsOnRun(shown) && shown.open ? 'Close' : 'Open');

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

  const pickAt = (spot: number) => {
    const found = stops[spot];

    if (found) pick(name, found.row.id, spot);
  };

  const step = (by: 1 | -1) => {
    if (!box.current) return;

    const next = moveToStop(box.current, {
      stops: stops.map(({ row }) => targetId(row.id)),
      current: lit && targetId(lit.row.id),
      by,
    });

    const spot = stops.findIndex(({ row }) => targetId(row.id) === next);

    pickAt(spot);
  };

  const scrolls = scrollKeys(box);

  const ends: Record<string, () => void> = {
    g: () => {
      pickAt(0);
      scrolls.g?.();
    },
    G: () => {
      pickAt(stops.length - 1);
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
    stops.length ? STEPS : SCROLLS,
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

  const settle = () => {
    if (lit) pickAt(stops.indexOf(lit));
  };

  usePaneKeys({ here, acts, press: takeKey, settle });
};

type RowListProps = Pick<RowKeysOptions, 'name' | 'enter' | 'extra' | 'acts'> & {
  start?: string;
  rows: readonly PageRow[];
  pinned?: readonly PageRow[];
};

export const RowList = ({ name, start, rows, pinned = [], enter, extra, acts }: RowListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { pick, fold } = usePageStore().getState();
  const takeFocus = useTakeFocus();
  const folds = usePage((state) => state.folds);
  const { pane } = usePagePane();
  const active = useActive();
  const foldId = (id: string) => `${name} ${id}`;

  const setFold = (id: string, open: boolean) => {
    fold(foldId(id), open);
    pick(name, id);
  };

  const turns = { folded: (id: string) => folds[foldId(id)], fold: setFold };
  const shown = shownRows(rows, turns);
  const below = shownRows(pinned, turns);
  const stops = [...shown, ...below].filter(isStop);

  const chosen = useLitId(
    name,
    stops.map(({ row }) => row.id),
    start,
  );

  const lit = stops.find(({ row }) => row.id === chosen);
  const litId = lit && targetId(lit.row.id);

  const run = (each: ShownRow) => {
    if (foldsOnRun(each)) setFold(each.row.id, !each.open);
    else each.row.run?.();
  };

  useRowKeys({ name, box, stops, lit, enter, extra, acts, onRun: run });

  useEffect(() => {
    if (litId) box.current?.scrollChildIntoView(litId);
  }, [litId]);

  const draw = (each: ShownRow, index: number) => {
    const { row } = each;
    const isLit = each === lit;

    return (
      <Row
        key={row.id}
        shown={each}
        first={index === 0}
        lit={isLit && active}
        chosen={isLit && pane === 'list'}
        onFold={() => {
          takeFocus();
          setFold(row.id, !each.open);
        }}
        onPress={() => {
          takeFocus();
          pick(name, row.id, stops.indexOf(each));

          if (row.press) row.press();
          else run(each);
        }}
      />
    );
  };

  return (
    <>
      <scrollbox
        ref={box}
        flexGrow={1}
        flexShrink={1}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {shown.map(draw)}
      </scrollbox>
      {below.length > 0 && (
        <box flexDirection="column" flexShrink={0} marginTop={1}>
          {below.map(draw)}
        </box>
      )}
    </>
  );
};
