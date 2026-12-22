import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { Prose } from '@visor/cli-shared/code/Prose';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { useRef } from 'react';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import { readable } from './readable';

const WIDTH = 92;
const CHROME = 8;

const CLOSES = new Set(['escape', 'q', 'return']);

const linesOf = (text: string, width: number) =>
  text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 1);

export const Reader = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const hex = useHex();
  const window = useTerminalDimensions();
  const box = useRef<ScrollBoxRenderable>(null);
  const open = useChat((state) => state.open);
  const target = useChat((state) => state.target);
  const shown = readable(snapshot, target);

  usePaneKeys('overlay', (event) => {
    const key = keyName(event);
    const scrolls = scrollKeys(box);

    if (CLOSES.has(key)) open(undefined);
    else if (Object.hasOwn(scrolls, key)) scrolls[key]?.();

    return true;
  });

  if (!shown) return null;

  const { title, about, text, plain } = shown;
  const lines = linesOf(text, Math.min(WIDTH, window.width - 4) - 6);

  return (
    <Popup title={title} about={about} width={WIDTH}>
      <scrollbox
        ref={box}
        height={Math.max(1, Math.min(lines, window.height - CHROME))}
        marginTop={1}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {plain ? (
          <text fg={hex.secondary} wrapMode="word">
            {text}
          </text>
        ) : (
          <Prose text={text} />
        )}
      </scrollbox>
    </Popup>
  );
};
