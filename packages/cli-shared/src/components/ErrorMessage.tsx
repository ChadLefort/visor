import { TextAttributes } from '@opentui/core';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { KeyHint } from './KeyHint';

type ErrorMessageProps = {
  message: string;
  hint?: string;
  onBack?: () => void;
};

export const ErrorMessage = ({ message, hint, onBack }: ErrorMessageProps) => {
  const hex = useHex();

  useViewKeyboard((event) => {
    if (onBack && event.eventType === 'press' && isBackKey(event.name)) onBack();
  });

  return (
    <box flexDirection="column">
      <text fg={hex.error} attributes={TextAttributes.BOLD}>
        {icons.error} {message}
      </text>
      {hint && (
        <text fg={hex.warn}>
          {icons.lightbulb} {hint}
        </text>
      )}
      {onBack && <KeyHint hints={[{ key: 'h/q/esc', label: 'Back' }]} />}
    </box>
  );
};
