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
import { useEffect, useRef, useState } from 'react';

import { HiddenInput } from './HiddenInput';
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

type Search = { placeholder?: string; first?: string; onText: (text: string) => void };

type Field = Search & { icon: string; placeholder: string; hidden?: boolean };

type Confirm = { label: string; key: string; run: () => void };

type PickerProps = {
  title: string;
  about?: string;
  note?: Note;
  items: readonly PickerItem[];
  initial?: string;
  wide?: boolean;
  searchable?: boolean;
  searching?: boolean;
  search?: Search;
  field?: Field;
  confirm?: Confirm;
  maxRows?: number;
  empty?: string;
  onKey?: (key: string, item?: PickerItem) => boolean;
  onReach?: (item: PickerItem) => void;
  onLeave?: () => void;
};

const WIDTH = 60;
const WIDE = 80;
const CHROME = 11;
const EDGES = 4;
const NOTE_LINES = 5;
const INDENT = 2;
const HEADING_GAP = 1;
const CONFIRM_LINES = 2;
const NAME_ROOM = 24;
const NAME_SHRINKS_FIRST = 1000;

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

const rowId = ({ id }: PickerItem) => `picker-${id}`;

const headingAt = (items: readonly PickerItem[], index: number) => {
  const group = items[index]?.group;

  return group === items[index - 1]?.group ? undefined : group;
};

const linesOf = (items: readonly PickerItem[]) =>
  items.reduce(
    (lines, _, index) =>
      lines + 1 + (headingAt(items, index) ? 1 + (index === 0 ? 0 : HEADING_GAP) : 0),
    0,
  );

type PickerRowProps = {
  item: PickerItem;
  lit: boolean;
  first: boolean;
  heading?: string;
  onPress: () => void;
  onKey?: PickerProps['onKey'];
};

const PickerRow = ({ item, lit, first, heading, onPress, onKey }: PickerRowProps) => {
  const hex = useHex();
  const { fill, ...hover } = useHover();
  const { mark, label, key, detail, current, group } = item;
  const color = current ? hex.primary : hex.text;

  return (
    <box id={rowId(item)} flexDirection="column" flexShrink={0}>
      {heading && (
        <text
          fg={hex.secondary}
          attributes={TextAttributes.BOLD}
          wrapMode="none"
          marginTop={first ? 0 : HEADING_GAP}
        >
          {heading}
        </text>
      )}
      <box
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        paddingLeft={group ? INDENT : 0}
        backgroundColor={lit ? hex.focusBg : fill}
        onMouseUp={press(onPress)}
        {...hover}
      >
        <Line
          fg={color}
          attributes={lit ? TextAttributes.BOLD : undefined}
          flexShrink={NAME_SHRINKS_FIRST}
          minWidth={Math.min(NAME_ROOM, Bun.stringWidth(label))}
        >
          {mark}
          {mark ? '  ' : ''}
          {label}
        </Line>
        <box flexDirection="row" gap={2} flexShrink={1}>
          {detail && <Line fg={hex.muted}>{detail}</Line>}
          {current !== undefined && (
            <text fg={hex.primary} flexShrink={0}>
              {current ? icons.checkmark : ' '}
            </text>
          )}
          {key && (
            <text
              fg={hex.blue}
              flexShrink={0}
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

const SEARCH: Field = { icon: icons.search, placeholder: 'Search', onText: () => {} };

const writeKeyOf = ({ field }: PickerProps) => (field ? 'i' : '/');

const usePicker = (props: PickerProps) => {
  const { items, initial, searchable = true, searching, search, field, onKey, onReach } = props;
  const { confirm, onLeave } = props;
  const box = useRef<ScrollBoxRenderable>(null);
  const note = useRef<ScrollBoxRenderable>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(initial);
  const { close, vim } = usePopupHost();
  const [writing, setWriting] = useState(searchable && (searching || field !== undefined || !vim));
  const typed = field ?? search;
  const shown = typed ? items : matching(items, query);

  const at = Math.max(
    0,
    shown.findIndex(({ id }) => id === chosen),
  );

  const move = (by: number) => {
    const next = shown[Math.min(shown.length - 1, Math.max(0, at + by))];

    if (!next) return;

    setChosen(next.id);
    onReach?.(next);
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
    else if (searchable && key === writeKeyOf(props)) setWriting(true);
    else return false;

    return true;
  };

  usePopupKeys((event) => {
    const key = keyName(event);
    const direct = searchable ? undefined : items.find((item) => item.key === key);
    const by = MOVES[key];

    if (onKey?.(key, shown[at]) || scrollNote(note.current, key)) return true;

    if (direct) choose(direct);
    else if (!writing && confirm && key === confirm.key) confirm.run();
    else if (key === 'escape' && writing && vim) setWriting(false);
    else if (key === 'escape') leave();
    else if (key === 'return') choose(shown[at]);
    else if (by !== undefined) move(by);
    else return !writing && listKey(key);

    return true;
  });

  const write = (value: string) => {
    setQuery(value);
    typed?.onText(value);
    setChosen(undefined);
  };

  return { box, note, shown, at, choose, write, writing, startWriting: () => setWriting(true) };
};

type WritingLineProps = Field & { writeKey: string; writing: boolean; onWrite: () => void };

const WritingLine = (props: WritingLineProps) => {
  const { icon, placeholder, first, onText, hidden, writeKey, writing, onWrite } = props;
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
      {hidden ? (
        <HiddenInput focused={writing} placeholder={placeholder} first={first} onText={onText} />
      ) : (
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
      )}
      {!writing && (
        <text fg={hex.blue} flexShrink={0}>
          {writeKey}
        </text>
      )}
    </box>
  );
};

const ConfirmLine = ({ confirm: { label, key, run } }: { confirm: Confirm }) => {
  const hex = useHex();
  const { fill, ...hover } = useHover();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      backgroundColor={fill}
      onMouseUp={press(run)}
      {...hover}
    >
      <text fg={hex.primary} attributes={TextAttributes.BOLD}>
        {label}
      </text>
      <text fg={hex.blue}>{key}</text>
    </box>
  );
};

const usePickerRoom = (
  { note, wide = false, searchable = true, confirm, maxRows = Infinity }: PickerProps,
  listed: number,
) => {
  const window = useTerminalDimensions();
  const width = wide ? WIDE : WIDTH;
  const rows = Math.min(listed, maxRows);
  const room = window.height - CHROME - (confirm && searchable ? CONFIRM_LINES : 0);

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
  const { title, about, note, items, empty = '', search, field, searchable = true } = props;
  const { onKey, onLeave, confirm } = props;
  const hex = useHex();
  const { box, note: noteBox, shown, at, choose, write, writing, startWriting } = usePicker(props);

  const room = usePickerRoom(props, Math.max(1, linesOf(shown)));
  const lit = shown[at];
  const litId = lit && rowId(lit);

  useEffect(() => {
    if (litId) box.current?.scrollChildIntoView(litId);
  }, [box, litId, room.rows]);

  return (
    <Popup
      title={title}
      about={[about, room.noteLines < room.lines.length && SCROLL_HINT].filter(Boolean).join('  ')}
      width={room.width}
      onLeave={onLeave}
    >
      {note && <PickerNote box={noteBox} lines={room.lines} height={room.noteLines} />}
      {searchable && (
        <WritingLine
          {...SEARCH}
          {...search}
          {...field}
          onText={write}
          writeKey={writeKeyOf(props)}
          writing={writing}
          onWrite={startWriting}
        />
      )}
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
            first={index === 0}
            heading={headingAt(shown, index)}
            onPress={() => choose(item)}
            onKey={onKey}
          />
        ))}
      </scrollbox>
      {confirm && <ConfirmLine confirm={confirm} />}
    </Popup>
  );
};
