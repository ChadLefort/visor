import { decodePasteBytes } from '@opentui/core';
import type { KeyEvent } from '@opentui/core';
import { useKeyboard, usePaste } from '@opentui/react';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useRef, useState } from 'react';

type HiddenInputProps = {
  focused: boolean;
  placeholder: string;
  first?: string;
  onText: (text: string) => void;
};

const typed = ({ ctrl, meta, sequence }: KeyEvent) =>
  !ctrl && !meta && /^\P{Cc}+$/u.test(sequence) ? sequence : undefined;

// oxlint-disable-next-line visor/comments -- what OpenTUI has no option for
// OpenTUI's own input can't hide what it holds, so this one draws a dot for each character.
export const HiddenInput = ({ focused, placeholder, first = '', onText }: HiddenInputProps) => {
  const hex = useHex();
  const text = useRef(first);
  const [dots, setDots] = useState(() => Array.from(first).length);

  const write = (next: string) => {
    text.current = next;
    setDots(Array.from(next).length);
    onText(next);
  };

  useKeyboard((event) => {
    if (!focused || event.eventType === 'release') return;

    const letter = typed(event);

    if (event.name === 'backspace') write(Array.from(text.current).slice(0, -1).join(''));
    else if (event.ctrl && event.name === 'u') write('');
    else if (letter) write(text.current + letter);
  });

  usePaste((event) => {
    if (focused) write(text.current + decodePasteBytes(event.bytes).trim());
  });

  return (
    <text flexGrow={1} wrapMode="none" fg={hex.muted}>
      <span fg={hex.text}>{'•'.repeat(dots)}</span>
      {focused && <span fg={hex.primary}>▏</span>}
      {dots === 0 && placeholder}
    </text>
  );
};
