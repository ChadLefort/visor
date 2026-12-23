import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { ToolCall } from '@visor/shared/transcript/tool-batches';
import { useRef } from 'react';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import { ToolBody } from './ToolBody';
import { shownTool } from './ToolRow';
import type { Stages } from './ToolRow';

const CLOSES: ReadonlySet<string> = new Set(['q', 'escape', 'v', 'return']);
const CHROME = 8;

export const FullOutput = ({ call, stages }: { call: ToolCall; stages: Stages }) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { width, height } = useTerminalDimensions();
  const open = useChat((state) => state.open);
  const { message, presentation, running } = shownTool(call, stages, true);

  usePaneKeys('overlay', (event) => {
    const key = keyName(event);

    if (CLOSES.has(key)) open(undefined);
    else scrollKeys(box)[key]?.();

    return true;
  });

  return (
    <Popup title={presentation.label} about={presentation.subject} width={width}>
      <scrollbox
        ref={box}
        height={height - CHROME}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        <ToolBody {...{ message, presentation, running }} />
      </scrollbox>
    </Popup>
  );
};
