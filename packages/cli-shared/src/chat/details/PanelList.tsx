import type { ScrollBoxRenderable } from '@opentui/core';
import { press, rightPress } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode, RefObject } from 'react';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { DETAIL_TABS, useChat, useChatStore } from '../screen/store';
import { moveToStop } from '../window/next-stop';
import { scrollKeys } from '../window/scroll-keys';
import { scrollbar } from '../window/scrollbar';
import { nearEnd, useScrollRead } from '../window/useScrollRead';
import type { MoreToRead } from '../window/useScrollRead';

export type PanelRow = {
  id: string;
  spaced?: boolean;
  start: ReactNode;
  end?: ReactNode;
  run?: () => void;
  menu?: () => void;
};

type PanelListProps = {
  rows: readonly PanelRow[];
  later?: MoreToRead;
  note?: string;
  onKey?: (key: string, id?: string) => boolean;
};

const rowId = (id: string) => `detail-${id}`;

type PanelKeysOptions = Pick<PanelListProps, 'onKey'> & {
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly PanelRow[];
};

const usePanelKeys = ({ box, stops, onKey }: PanelKeysOptions) => {
  const store = useChatStore();
  const scrolls = scrollKeys(box);

  usePaneKeys('details', (event) => {
    const key = keyName(event);
    const { select, showTab, tab, selected: chosen } = store.getState();
    const selected = stops.find(({ id }) => id === chosen.details) ?? stops[0];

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

    if (onKey?.(key, selected?.id)) return true;

    if (key === 'j' || key === 'down') move(1);
    else if (key === 'k' || key === 'up') move(-1);
    else if (key === 'L' || key === 'l' || key === 'right') turn(1);
    else if (key === 'H' || key === 'h' || key === 'left') turn(-1);
    else if (key === 'return' || key === 'o') selected?.run?.();
    else if (Object.hasOwn(scrolls, key)) scrolls[key]?.();
    else return false;

    return true;
  });
};

export const PanelList = ({ rows, note, later, onKey }: PanelListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const select = useChat((state) => state.select);
  const chosen = useChat((state) => state.selected.details);
  const focused = useChat((state) => state.pane === 'details' && !state.overlay);
  const stops = rows.filter(({ run }) => run);
  const selected = stops.find(({ id }) => id === chosen) ?? stops[0];

  usePanelKeys({ box, stops, onKey });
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
