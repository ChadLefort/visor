import type { ScrollBoxRenderable } from '@opentui/core';
import { press, rightPress } from '@visor/cli-shared/components/press';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { STEPS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { moveToStop } from '@visor/cli-shared/navigation/next-stop';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { ReactNode, RefObject } from 'react';
import { useRef } from 'react';

import { usePaneMoves } from '../keys/keys';
import { writeMove } from '../keys/moves';
import { DETAIL_TABS, useChat, useChatStore } from '../screen/store';
import type { ChatState } from '../screen/store';
import { nearEnd, useScrollRead } from './useScrollRead';
import type { MoreToRead } from './useScrollRead';

export type PanelRow = {
  id: string;
  spaced?: boolean;
  start: ReactNode;
  end?: ReactNode;
  run?: () => void;
  menu?: () => void;
  moves?: readonly PaneMove[];
};

type PanelListProps = {
  rows: readonly PanelRow[];
  later?: MoreToRead;
  note?: string;
  moves?: (state: ChatState, id?: string) => readonly PaneMove[];
};

const chosenRow = (stops: readonly PanelRow[], { selected }: Pick<ChatState, 'selected'>) =>
  stops.find(({ id }) => id === selected.details) ?? stops[0];

const rowId = (id: string) => `detail-${id}`;

type PanelKeysOptions = Pick<PanelListProps, 'moves'> & {
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly PanelRow[];
};

const usePanelKeys = ({ box, stops, moves }: PanelKeysOptions) => {
  const store = useChatStore();
  const scrolls = scrollKeys(box);

  const movesNow = (state: ChatState): PaneMove[] => {
    const selected = chosenRow(stops, state);

    return [
      STEPS,
      ...(selected ? [{ key: 'enter', label: 'Open', run: selected.run }] : []),
      ...(selected?.moves ?? []),
      ...(moves?.(state, selected?.id) ?? []),
      { key: 'H/L', label: 'Tabs' },
      { key: 'ctrl+d', label: 'Hide', run: () => state.showDetails(false) },
      writeMove(state),
    ];
  };

  usePaneMoves('details', movesNow, (event) => {
    const key = keyName(event);
    const state = store.getState();
    const { select, showTab, tab } = state;
    const selected = chosenRow(stops, state);

    const move = (by: 1 | -1) => {
      const view = box.current;

      if (!view) return;

      const next = moveToStop(view, {
        stops: stops.map(({ id }) => rowId(id)),
        current: selected && rowId(selected.id),
        by,
      });

      if (next) select('details', stops.find(({ id }) => rowId(id) === next)?.id);
    };

    const turn = (by: number) => {
      const tabs = DETAIL_TABS.length;

      showTab(DETAIL_TABS[(DETAIL_TABS.indexOf(tab) + by + tabs) % tabs] ?? tab);
    };

    if (key === 'j' || key === 'down') move(1);
    else if (key === 'k' || key === 'up') move(-1);
    else if (key === 'L' || key === 'l' || key === 'right') turn(1);
    else if (key === 'H' || key === 'h' || key === 'left') turn(-1);
    else if (key === 'o') selected?.run?.();
    else if (Object.hasOwn(scrolls, key)) scrolls[key]?.();
    else return false;

    return true;
  });
};

export const PanelList = ({ rows, note, later, moves }: PanelListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const select = useChat((state) => state.select);
  const chosen = useChat((state) => state.selected.details);
  const focused = useChat((state) => state.pane === 'details' && !state.overlay);
  const stops = rows.filter(({ run }) => run);
  const selected = stops.find(({ id }) => id === chosen) ?? stops[0];

  usePanelKeys({ box, stops, moves });
  useScrollRead({ box, source: later, isNear: nearEnd });

  return (
    <scrollbox
      ref={box}
      flexGrow={1}
      flexShrink={1}
      focusable={false}
      verticalScrollbarOptions={scrollbar(hex)}
    >
      {note && (
        <text fg={hex.muted} wrapMode="word" paddingX={1}>
          {note}
        </text>
      )}
      {rows.map(({ id, spaced, start, end, run, menu }) => (
        <box
          key={id}
          id={rowId(id)}
          flexDirection="row"
          justifyContent="space-between"
          gap={1}
          flexShrink={0}
          marginTop={spaced ? 1 : 0}
          paddingX={1}
          backgroundColor={focused && id === selected?.id ? hex.focusBg : undefined}
          onMouseDown={
            menu &&
            rightPress(() => {
              select('details', id);
              menu();
            })
          }
          onMouseUp={
            run &&
            press(() => {
              select('details', id);
              run();
            })
          }
        >
          {start}
          {end}
        </box>
      ))}
    </scrollbox>
  );
};
