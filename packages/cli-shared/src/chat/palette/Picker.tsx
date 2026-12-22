import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ReactNode, RefObject } from 'react';
import { useRef, useState } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import { matching } from './matching';
import { Popup } from './Popup';
import { SCROLL_HINT, scrollByKey } from './scroll-keys';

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
  items: readonly PickerItem[];
  initial?: string;
  wide?: boolean;
  searchable?: boolean;
  typing?: Typing;
  empty: string;
  children?: ReactNode;
  onKey?: (key: string, item?: PickerItem) => boolean;
  onReach?: (item: PickerItem) => void;
  onLeave?: () => void;
};

const WIDTH = 60;
const WIDE = 80;
const CHROME = 10;
const EDGES = 4;
const NOTE_LINES = 5;

const LIST_KEYS: Record<string, string> = { j: 'down', k: 'up', q: 'escape' };

const rowId = ({ id }: PickerItem) => `picker-${id}`;

type PickerRowProps = {
  item: PickerItem;
  lit: boolean;
  heading?: string;
  onPress: () => void;
  onKey?: PickerProps['onKey'];
};

const PickerRow = ({ item, lit, heading, onPress, onKey }: PickerRowProps) => {
  const hex = useHex();
  const { mark, label, key, detail, current } = item;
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
        <box flexDirection="row" gap={2} flexShrink={0}>
          <text fg={hex.muted} wrapMode="none">
            {detail}
            {current !== undefined && (
              <span fg={hex.primary}>{current ? `  ${icons.checkmark}` : '   '}</span>
            )}
          </text>
          {key && (
            <text
              fg={hex.blue}
              onMouseUp={press(() => {
                if (!onKey?.(key, item)) onPress();
              })}
            >
              {key}
            </text>
          )}
        </box>
      </box>
    </box>
  );
};

const SEARCH: Typing = { icon: icons.search, placeholder: 'Search', onText: () => {} };

const usePicker = (props: PickerProps) => {
  const { items, initial, searchable = true, typing, onKey, onReach, onLeave } = props;
  const box = useRef<ScrollBoxRenderable>(null);
  const note = useRef<ScrollBoxRenderable>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(initial);
  const close = useChat((state) => state.open);
  const shown = typing ? items : matching(items, query);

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

    if (onKey?.(typed, shown[at])) return true;

    if (direct) choose(direct);
    else if (key === 'escape') leave();
    else if (key === 'return') choose(shown[at]);
    else if (key === 'down' || key === 'ctrl+n' || key === 'ctrl+j') move(1);
    else if (key === 'up' || key === 'ctrl+p' || key === 'ctrl+k') move(-1);
    else return scrollByKey(note.current, key);

    return true;
  });

  const search = (value: string) => {
    setQuery(value);
    typing?.onText(value);
    setChosen(undefined);
  };

  return { box, note, shown, at, choose, search };
};

const TypingField = ({ icon, placeholder, first, onText }: Typing) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={2} flexShrink={0} border={['bottom']} borderColor={hex.border}>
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
        onInput={onText}
      />
    </box>
  );
};

type PickerNoteProps = { box: RefObject<ScrollBoxRenderable | null>; text: string; lines: number };

const PickerNote = ({ box, text, lines }: PickerNoteProps) => {
  const hex = useHex();

  return (
    <box flexShrink={0} border={['bottom']} borderColor={hex.border}>
      <scrollbox
        ref={box}
        height={lines}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        <text fg={hex.secondary} wrapMode="word">
          {text}
        </text>
      </scrollbox>
    </box>
  );
};

const usePickerRoom = ({ note, wide = false }: PickerProps, rows: number) => {
  const window = useTerminalDimensions();
  const width = wide ? WIDE : WIDTH;
  const room = window.height - CHROME;

  if (!note) {
    return { width, noteLines: 0, isClipped: false, rows: Math.max(1, Math.min(rows, room)) };
  }

  const inside = Math.min(width, window.width - EDGES) - EDGES - 1;
  const lines = Bun.wrapAnsi(note, inside).split('\n').length;
  const noteLines = Math.min(lines, Math.max(NOTE_LINES, room - rows - 1));

  return {
    width,
    noteLines,
    isClipped: noteLines < lines,
    rows: Math.max(1, Math.min(rows, room - noteLines - 1)),
  };
};

export const Picker = (props: PickerProps) => {
  const { title, about, note, items, empty, typing = SEARCH, searchable = true } = props;
  const { children, onKey, onLeave } = props;
  const hex = useHex();
  const { box, note: noteBox, shown, at, choose, search } = usePicker(props);

  const room = usePickerRoom(
    props,
    Math.max(1, shown.length) + new Set(shown.map(({ group }) => group).filter(Boolean)).size,
  );

  return (
    <Popup
      title={title}
      about={[about, room.isClipped && SCROLL_HINT].filter(Boolean).join('  ')}
      width={room.width}
      onLeave={onLeave}
    >
      {note && <PickerNote box={noteBox} text={note} lines={room.noteLines} />}
      {children}
      {searchable && <TypingField {...typing} onText={search} />}
      <scrollbox
        ref={box}
        height={room.rows}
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
            onKey={onKey}
          />
        ))}
      </scrollbox>
    </Popup>
  );
};
