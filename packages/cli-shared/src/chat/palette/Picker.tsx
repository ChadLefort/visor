import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import { Popup } from './Popup';

export type PickerItem = {
  id: string;
  label: string;
  detail?: string;
  group?: string;
  mark?: ReactNode;
  current?: boolean;
  also?: string;
  key?: string;
  run: () => void;
};

type Typing = {
  icon: string;
  placeholder: string;
  first?: string;
  onText: (text: string) => void;
};

type PickerProps = {
  title: string;
  about?: string;
  note?: string;
  wholeNote?: boolean;
  items: readonly PickerItem[];
  initial?: string;
  wide?: boolean;
  searchable?: boolean;
  typing?: Typing;
  empty: string;
  children?: ReactNode;
  onKey?: (key: string) => boolean;
  onReach?: (item: PickerItem) => void;
  onLeave?: () => void;
};

const WIDTH = 60;
const WIDE = 80;
const CHROME = 10;
const NOTE_LINES = 5;

const found = (items: readonly PickerItem[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  return items.filter(({ label, detail = '', group = '', also = '' }) => {
    const text = `${label} ${detail} ${group} ${also}`.toLowerCase();

    return words.every((word) => text.includes(word));
  });
};

const LIST_KEYS: Record<string, string> = { j: 'down', k: 'up', q: 'escape' };

const rowId = ({ id }: PickerItem) => `picker-${id}`;

type PickerRowProps = { item: PickerItem; lit: boolean; heading?: string; onPress: () => void };

const PickerRow = ({ item, lit, heading, onPress }: PickerRowProps) => {
  const hex = useHex();
  const { mark, label, key, detail = key, current } = item;
  const color = current ? hex.primary : hex.text;

  return (
    <box id={rowId(item)} flexDirection="column" flexShrink={0}>
      {heading && (
        <text fg={hex.muted} wrapMode="none">
          {heading}
        </text>
      )}
      <box
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        backgroundColor={lit ? hex.focusBg : undefined}
        onMouseUp={press(onPress)}
      >
        <Line fg={color} attributes={lit ? TextAttributes.BOLD : undefined}>
          {mark}
          {mark ? '  ' : ''}
          {label}
        </Line>
        <text fg={hex.muted} wrapMode="none" flexShrink={0}>
          {detail}
          {current !== undefined && (
            <span fg={hex.primary}>{current ? `  ${icons.checkmark}` : '   '}</span>
          )}
        </text>
      </box>
    </box>
  );
};

const SEARCH = { icon: icons.search, placeholder: 'Search', first: undefined };

const usePicker = (props: PickerProps) => {
  const { items, initial, searchable = true, typing, onKey, onReach, onLeave } = props;
  const box = useRef<ScrollBoxRenderable>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(initial);
  const close = useChat((state) => state.open);
  const shown = typing ? items : found(items, query);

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

  const leave = onLeave ?? (() => close(undefined));

  const choose = (item: PickerItem | undefined) => {
    if (!item) return;

    if (!onLeave) close(undefined);

    item.run();
  };

  usePaneKeys('overlay', (event) => {
    const typed = keyName(event);
    const key = searchable ? typed : (LIST_KEYS[typed] ?? typed);
    const direct = searchable ? undefined : items.find((item) => item.key === typed);

    if (onKey?.(typed)) return true;

    if (direct) choose(direct);
    else if (key === 'escape') leave();
    else if (key === 'return') choose(shown[at]);
    else if (key === 'down' || key === 'ctrl+n' || key === 'ctrl+j') move(1);
    else if (key === 'up' || key === 'ctrl+p' || key === 'ctrl+k') move(-1);
    else return false;

    return true;
  });

  const search = (value: string) => {
    setQuery(value);
    typing?.onText(value);
    setChosen(undefined);
  };

  return { box, shown, at, choose, search };
};

type PickerNoteProps = { note: string; whole?: boolean };

const PickerNote = ({ note, whole }: PickerNoteProps) => {
  const hex = useHex();

  return (
    <box
      flexShrink={0}
      maxHeight={whole ? undefined : NOTE_LINES}
      border={['bottom']}
      borderColor={hex.border}
    >
      <text fg={hex.secondary} wrapMode="word">
        {note}
      </text>
    </box>
  );
};

export const Picker = (props: PickerProps) => {
  const { title, about, note, wholeNote, items, empty, wide = false, searchable = true } = props;
  const { children, onLeave } = props;
  const { icon, placeholder, first } = props.typing ?? SEARCH;
  const hex = useHex();
  const { height } = useTerminalDimensions();
  const { box, shown, at, choose, search } = usePicker(props);
  const rows = shown.length + new Set(shown.map(({ group }) => group).filter(Boolean)).size;

  return (
    <Popup title={title} about={about} width={wide ? WIDE : WIDTH} onLeave={onLeave}>
      {note && <PickerNote note={note} whole={wholeNote} />}
      {children}
      {searchable && (
        <box
          flexDirection="row"
          gap={2}
          flexShrink={0}
          border={['bottom']}
          borderColor={hex.border}
        >
          <text fg={hex.muted}>{icon}</text>
          <input
            focused
            flexGrow={1}
            value={first}
            placeholder={placeholder}
            placeholderColor={hex.muted}
            textColor={hex.text}
            focusedTextColor={hex.text}
            backgroundColor={hex.panel}
            focusedBackgroundColor={hex.panel}
            cursorColor={hex.primary}
            onInput={search}
          />
        </box>
      )}
      <scrollbox
        ref={box}
        height={Math.max(1, Math.min(rows, height - CHROME))}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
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
    </Popup>
  );
};
