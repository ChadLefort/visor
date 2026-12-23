import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

export const Output = ({ children }: { children: ReactNode }) => {
  const hex = useHex();

  return (
    <box flexDirection="column" paddingX={1} backgroundColor={hex.inputBg}>
      {children}
    </box>
  );
};

export const OutputText = ({ text }: { text: string }) => {
  const hex = useHex();

  return (
    <Output>
      <text fg={hex.secondary} wrapMode="word">
        {Bun.stripANSI(text).trim()}
      </text>
    </Output>
  );
};
