import type { ScrollBoxRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode, RefObject } from 'react';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { DETAIL_TABS, useChat, useChatStore } from '../screen/store';
import { scrollbar } from '../window/scrollbar';

export type PanelRow = {
  id: string;
  start: ReactNode;
  end?: ReactNode;
  run?: () => void;
};

type PanelListProps = {
  rows: readonly PanelRow[];
  note?: string;
  onKey?: (key: string) => boolean;
};

const SCROLL_LINES = 2;

type PanelKeysOptions = Pick<PanelListProps, 'onKey'> & {
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly PanelRow[];
  selected?: PanelRow;
};

const usePanelKeys = ({ box, stops, selected, onKey }: PanelKeysOptions) => {
  const store = useChatStore();

  usePaneKeys('details', (event) => {
    const key = keyName(event);
    const { select, showTab, tab } = store.getState();

    const move = (by: number) => {
      const next = selected && stops[stops.indexOf(selected) + by];

      if (!next) return box.current?.scrollBy(by * SCROLL_LINES);

      select('details', next.id);
      box.current?.scrollChildIntoView(`detail-${next.id}`);
    };

    const turn = (by: number) => {
      const tabs = DETAIL_TABS.length;

      showTab(DETAIL_TABS[(DETAIL_TABS.indexOf(tab) + by + tabs) % tabs] ?? tab);
    };

    if (onKey?.(key)) return true;

    if (key === 'j' || key === 'down') move(1);
    else if (key === 'k' || key === 'up') move(-1);
    else if (key === 'L' || key === 'l' || key === 'right') turn(1);
    else if (key === 'H' || key === 'h' || key === 'left') turn(-1);
    else if (key === 'return' || key === 'o') selected?.run?.();
    else return false;

    return true;
  });
};

export const PanelList = ({ rows, note, onKey }: PanelListProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const select = useChat((state) => state.select);
  const chosen = useChat((state) => state.selected.details);
  const focused = useChat((state) => state.pane === 'details' && !state.overlay);
  const stops = rows.filter(({ run }) => run);
  const selected = stops.find(({ id }) => id === chosen) ?? stops[0];

  usePanelKeys({ box, stops, selected, onKey });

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
      {rows.map(({ id, start, end, run }) => (
        <box
          key={id}
          id={`detail-${id}`}
          flexDirection="row"
          justifyContent="space-between"
          gap={1}
          flexShrink={0}
          paddingX={1}
          backgroundColor={focused && id === selected?.id ? hex.focusBg : undefined}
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
