import { TextAttributes } from '@opentui/core';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { useHex } from '@visor/cli-shared/theme/colors';

export const EmptyState = ({ label, onBack }: { label: string; onBack: () => void }) => {
  const hex = useHex();

  useViewKeyboard((event) => {
    if (event.eventType === 'press' && isBackKey(event.name)) onBack();
  });

  return (
    <box flexDirection="column" gap={1}>
      <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
        {label}
      </text>
      <KeyHint hints={[{ key: 'h/q', label: 'Back' }]} />
    </box>
  );
};
