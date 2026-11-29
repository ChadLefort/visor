import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

type Hint = {
  key: string;
  label: string;
};

type KeyHintProps = {
  hints: Hint[];
};

export const KeyHint = ({ hints }: KeyHintProps) => {
  const hex = useHex();

  return (
    <box flexShrink={0}>
      <text>
        {hints.map((hint, idx) => (
          <span key={hint.key}>
            {idx > 0 ? '  ' : ''}
            <span fg={hex.blue} attributes={TextAttributes.BOLD}>
              {hint.key}
            </span>
            <span fg={hex.muted}> {hint.label}</span>
          </span>
        ))}
      </text>
    </box>
  );
};
