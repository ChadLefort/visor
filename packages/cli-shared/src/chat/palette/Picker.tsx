import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';

type PickerItem = {
  id: string;
  label: string;
  detail?: string;
  group?: string;
  mark?: ReactNode;
  also?: string;
  run: () => void;
};

type PickerProps = {
  title: string;
  items: readonly PickerItem[];
  initial?: string;
  empty: string;
  onReach?: (item: PickerItem) => void;
};

const WIDTH = 72;

const found = (items: readonly PickerItem[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  return items.filter(({ label, detail = '', group = '', also = '' }) => {
    const text = `${label} ${detail} ${group} ${also}`.toLowerCase();

    return words.every((word) => text.includes(word));
  });
};

const rowId = ({ id }: PickerItem) => `picker-${id}`;

type PickerRowProps = { item: PickerItem; lit: boolean; heading?: string; onPress: () => void };

const PickerRow = ({ item, lit, heading, onPress }: PickerRowProps) => {
  const hex = useHex();
  const { mark, label, detail } = item;

  return (
    <box id={rowId(item)} flexDirection="column" flexShrink={0}>
      {heading && (
        <text fg={hex.muted} attributes={TextAttributes.BOLD}>
          {heading}
        </text>
      )}
      <box
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        paddingX={1}
        backgroundColor={lit ? hex.focusBg : undefined}
        onMouseUp={press(onPress)}
      >
        <Line fg={lit ? hex.primary : hex.text}>
          {mark}
          {mark ? '  ' : ''}
          {label}
        </Line>
        {detail && (
          <text fg={hex.muted} wrapMode="none" flexShrink={0}>
            {detail}
          </text>
        )}
      </box>
    </box>
  );
};

const usePicker = ({ items, initial, onReach }: PickerProps) => {
  const box = useRef<ScrollBoxRenderable>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(initial);
  const close = useChat((state) => state.open);
  const shown = found(items, query);

  const at = Math.max(
    0,
    shown.findIndex(({ id }) => id === chosen),
  );

  const move = (by: number) => {
    const next = shown[Math.min(shown.length - 1, Math.max(0, at + by))];

    if (!next) return;

    setChosen(next.id);
    onReach?.(next);
    box.current?.scrollChildIntoView(rowId(next));
  };

  const choose = (item: PickerItem | undefined) => {
    if (!item) return;

    close(undefined);
    item.run();
  };

  usePaneKeys('overlay', (event) => {
    const key = keyName(event);

    if (key === 'escape') close(undefined);
    else if (key === 'return') choose(shown[at]);
    else if (key === 'down' || key === 'ctrl+n' || key === 'ctrl+j') move(1);
    else if (key === 'up' || key === 'ctrl+p' || key === 'ctrl+k') move(-1);
    else return false;

    return true;
  });

  const search = (value: string) => {
    setQuery(value);
    setChosen(undefined);
  };

  return { box, shown, at, choose, search };
};

export const Picker = (props: PickerProps) => {
  const { title, items, empty } = props;
  const hex = useHex();
  const { width, height } = useTerminalDimensions();
  const { box, shown, at, choose, search } = usePicker(props);
  const columns = Math.min(WIDTH, width - 4);
  const rows = Math.min(shown.length + new Set(shown.map(({ group }) => group)).size, height - 10);

  return (
    <box
      position="absolute"
      top={Math.max(1, Math.floor(height * 0.15))}
      left={Math.floor((width - columns) / 2)}
      width={columns}
      flexDirection="column"
      borderStyle="rounded"
      borderColor={hex.primary}
      backgroundColor={hex.panel}
      title={` ${title} `}
      paddingX={1}
      zIndex={30}
    >
      <input
        focused
        placeholder="Search..."
        placeholderColor={hex.muted}
        textColor={hex.text}
        focusedTextColor={hex.text}
        backgroundColor={hex.panel}
        focusedBackgroundColor={hex.panel}
        cursorColor={hex.primary}
        onInput={search}
      />
      <scrollbox
        ref={box}
        height={Math.max(1, rows)}
        focusable={false}
        verticalScrollbarOptions={{ showArrows: false }}
      >
        {!shown.length && <text fg={hex.muted}>{items.length ? 'Nothing matches.' : empty}</text>}
        {shown.map((item, index) => (
          <PickerRow
            key={item.id}
            item={item}
            lit={index === at}
            heading={item.group === shown[index - 1]?.group ? undefined : item.group}
            onPress={() => choose(item)}
          />
        ))}
      </scrollbox>
    </box>
  );
};
