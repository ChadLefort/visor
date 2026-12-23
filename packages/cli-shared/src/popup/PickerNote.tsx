import type { ScrollBoxRenderable } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { RefObject } from 'react';

export type NoteLine = { text: string; tone: 'text' | 'secondary' | 'muted' | 'warn' | 'error' };

export type Note = string | readonly NoteLine[];

export const wrappedNote = (note: Note, width: number): NoteLine[] =>
  (typeof note === 'string' ? [{ text: note, tone: 'secondary' as const }] : note).flatMap(
    ({ text, tone }) =>
      Bun.wrapAnsi(text, width, { hard: true, trim: false })
        .split('\n')
        .map((line) => ({ text: line, tone })),
  );

export const SCROLL_HINT = 'Ctrl-D and Ctrl-U scroll';

const SCROLLS: Record<string, number> = {
  'ctrl+d': 0.5,
  pagedown: 0.5,
  'ctrl+u': -0.5,
  pageup: -0.5,
};

export const scrollNote = (view: ScrollBoxRenderable | null, key: string) => {
  const by = SCROLLS[key];

  if (!view || by === undefined || view.scrollHeight <= view.viewport.height) return false;

  view.scrollBy(by, 'viewport');

  return true;
};

type PickerNoteProps = {
  box: RefObject<ScrollBoxRenderable | null>;
  lines: readonly NoteLine[];
  height: number;
};

export const PickerNote = ({ box, lines, height }: PickerNoteProps) => {
  const hex = useHex();

  return (
    <box flexShrink={0} border={['bottom']} borderColor={hex.border}>
      <scrollbox
        ref={box}
        height={height}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {lines.map(({ text, tone }, index) => (
          <text key={`${index} ${text}`} fg={hex[tone]} wrapMode="none">
            {text || ' '}
          </text>
        ))}
      </scrollbox>
    </box>
  );
};
