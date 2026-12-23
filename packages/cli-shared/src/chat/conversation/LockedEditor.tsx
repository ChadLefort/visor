import { keyName } from '@visor/cli-shared/navigation/key-name';
import { useHex } from '@visor/cli-shared/theme/colors';

import { usePaneKeys } from '../keys/keys';

type LockedEditorProps = { text: string; onLeave: () => void };

const MAX_LINES = 6;

export const LockedEditor = ({ text, onLeave }: LockedEditorProps) => {
  const hex = useHex();

  usePaneKeys('composer', (event) => {
    if (keyName(event) === 'escape') onLeave();

    return !event.ctrl;
  });

  return (
    <box
      borderStyle="rounded"
      borderColor={hex.border}
      paddingX={1}
      flexShrink={0}
      maxHeight={MAX_LINES + 2}
      overflow="hidden"
    >
      <text fg={hex.muted} wrapMode="word">
        {text || ' '}
      </text>
    </box>
  );
};
