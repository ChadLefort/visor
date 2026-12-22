import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useRef } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { Popup } from '../pickers/Popup';
import { useChat } from '../screen/store';
import type { TranscriptRow, TranscriptSource } from '../transcript/transcript-rows';
import { scrollKeys } from '../window/scroll-keys';
import { scrollbar } from '../window/scrollbar';
import { ToolBody } from './ToolBody';
import { shownTool } from './ToolRow';

const CLOSES: ReadonlySet<string> = new Set(['q', 'escape', 'v', 'return']);
const CHROME = 5;

type FullProps = {
  row: Extract<TranscriptRow, { type: 'tool' }>;
  stages: TranscriptSource['stages'];
};

const Full = ({ row, stages }: FullProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { width, height } = useTerminalDimensions();
  const open = useChat((state) => state.open);
  const { message, presentation, running } = shownTool(row.call, stages, true);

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

type FullOutputProps = { rows: readonly TranscriptRow[]; stages: TranscriptSource['stages'] };

export const FullOutput = ({ rows, stages }: FullOutputProps) => {
  const target = useChat((state) => (state.overlay === 'output' ? state.target : undefined));
  const row = rows.find(({ id }) => id === target);

  return row?.type === 'tool' && <Full row={row} stages={stages} />;
};
