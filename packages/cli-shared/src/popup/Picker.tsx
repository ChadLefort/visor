import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { useHover } from '@visor/cli-shared/theme/useHover';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';

import { usePopupHost, usePopupKeys } from './host';
import { matching } from './matching';
import { PickerNote, SCROLL_HINT, scrollNote, wrappedNote } from './PickerNote';
import type { Note } from './PickerNote';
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
  isOld?: boolean;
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
  note?: Note;
  items: readonly PickerItem[];
  initial?: string;
  wide?: boolean;
  searchable?: boolean;
  typing?: Typing;
  empty: string;
  onKey?: (key: string, item?: PickerItem) => boolean;
  onReach?: (item: PickerItem) => void;
  onLeave?: () => void;
};

const WIDTH = 60;
const WIDE = 80;
const CHROME = 10;
const EDGES = 4;
const NOTE_LINES = 5;

const MOVES: Record<string, number> = {
  down: 1,
  'ctrl+n': 1,
  'ctrl+j': 1,
  up: -1,
  'ctrl+p': -1,
  'ctrl+k': -1,
};

const listMoves = (page: number): Record<string, number> => ({
  j: 1,
  k: -1,
  g: -Infinity,
  G: Infinity,
  'ctrl+d': page,
  'ctrl+u': -page,
});

const WRITE_KEYS = new Set(['i', '/']);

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
  const { fill, ...hover } = useHover();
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
        backgroundColor={lit ? hex.focusBg : fill}
        onMouseUp={press(onPress)}
        {...hover}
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
  const { close, vim } = usePopupHost();
  const [writing, setWriting] = useState(searchable);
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

  const leave = onLeave ?? close;

  const choose = (item: PickerItem | undefined) => {
    if (!item || item.isOld) return;

    if (!onLeave) close();

    item.run();
  };

  const listKey = (key: string) => {
    const by = listMoves(Math.ceil((box.current?.viewport.height ?? 0) / 2))[key];

    if (by !== undefined) move(by);
    else if (key === 'q') leave();
    else if (searchable && WRITE_KEYS.has(key)) setWriting(true);
    else return false;

    return true;
  };

  usePopupKeys((event) => {
    const key = keyName(event);
    const direct = searchable ? undefined : items.find((item) => item.key === key);
    const by = MOVES[key];

    if (onKey?.(key, shown[at]) || scrollNote(note.current, key)) return true;

    if (direct) choose(direct);
    else if (key === 'escape' && writing && vim) setWriting(false);
    else if (key === 'escape') leave();
    else if (key === 'return') choose(shown[at]);
    else if (by !== undefined) move(by);
    else return !writing && listKey(key);

    return true;
  });

  const search = (value: string) => {
    setQuery(value);
    typing?.onText(value);
    setChosen(undefined);
  };

  return { box, note, shown, at, choose, search, writing, write: () => setWriting(true) };
};

type TypingFieldProps = Typing & { writing: boolean; onWrite: () => void };

const TypingField = (props: TypingFieldProps) => {
  const { icon, placeholder, first, onText, writing, onWrite } = props;
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      gap={2}
      flexShrink={0}
      border={['bottom']}
      borderColor={hex.border}
      onMouseUp={press(onWrite)}
    >
      <text fg={hex.muted}>{icon}</text>
      <input
        focused={writing}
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
      {!writing && (
        <text fg={hex.blue} flexShrink={0}>
          i
        </text>
      )}
    </box>
  );
};

const usePickerRoom = ({ note, wide = false }: PickerProps, rows: number) => {
  const window = useTerminalDimensions();
  const width = wide ? WIDE : WIDTH;
  const room = window.height - CHROME;

  if (!note) {
    return { width, lines: [], noteLines: 0, rows: Math.max(1, Math.min(rows, room)) };
  }

  const inside = Math.min(width, window.width - EDGES) - EDGES - 1;
  const lines = wrappedNote(note, inside);
  const noteLines = Math.min(lines.length, Math.max(NOTE_LINES, room - rows - 1));

  return {
    width,
    lines,
    noteLines,
    rows: Math.max(1, Math.min(rows, room - noteLines - 1)),
  };
};

export const Picker = (props: PickerProps) => {
  const { title, about, note, items, empty, typing = SEARCH, searchable = true } = props;
  const { onKey, onLeave } = props;
  const hex = useHex();
  const { box, note: noteBox, shown, at, choose, search, writing, write } = usePicker(props);

  const room = usePickerRoom(
    props,
    Math.max(1, shown.length) + new Set(shown.map(({ group }) => group).filter(Boolean)).size,
  );

  return (
    <Popup
      title={title}
      about={[about, room.noteLines < room.lines.length && SCROLL_HINT].filter(Boolean).join('  ')}
      width={room.width}
      onLeave={onLeave}
    >
      {note && <PickerNote box={noteBox} lines={room.lines} height={room.noteLines} />}
      {searchable && <TypingField {...typing} onText={search} writing={writing} onWrite={write} />}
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
