import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

import { terminalSpans } from './terminal-spans';
import type { TerminalLook } from './terminal-spans';

const attributesOf = ({ bold, dim, italic, underline }: TerminalLook) =>
  (bold ? TextAttributes.BOLD : 0) |
  (dim ? TextAttributes.DIM : 0) |
  (italic ? TextAttributes.ITALIC : 0) |
  (underline ? TextAttributes.UNDERLINE : 0);

type TerminalTextProps = { text: string; color: string; bold?: boolean };

export const TerminalText = ({ text, color, bold = false }: TerminalTextProps) =>
  terminalSpans(text, useHex()).map((span, index) => (
    <span
      key={index}
      fg={span.color ?? color}
      attributes={attributesOf({ ...span, bold: bold || span.bold })}
    >
      {span.text}
    </span>
  ));

export const TerminalOutput = ({ text, color }: { text: string; color: string }) => (
  <text fg={color} wrapMode="word">
    <TerminalText text={text} color={color} />
  </text>
);
