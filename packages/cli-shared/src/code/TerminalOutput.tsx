import { createTextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

import { terminalSpans } from './terminal-spans';

type TerminalTextProps = { text: string; color: string; bold?: boolean };

export const TerminalText = ({ text, color, bold = false }: TerminalTextProps) =>
  terminalSpans(text, useHex()).map((span, index) => (
    <span
      key={index}
      fg={span.color ?? color}
      attributes={createTextAttributes({ ...span, bold: bold || span.bold })}
    >
      {span.text}
    </span>
  ));

export const TerminalOutput = ({ text, color }: { text: string; color: string }) => (
  <text fg={color} wrapMode="word">
    <TerminalText text={text} color={color} />
  </text>
);
