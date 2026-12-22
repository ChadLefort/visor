import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

import { terminalSpans } from './terminal-spans';
import type { TerminalLook } from './terminal-spans';

const attributesOf = ({ bold, dim, italic, underline }: TerminalLook) =>
  (bold ? TextAttributes.BOLD : 0) |
  (dim ? TextAttributes.DIM : 0) |
  (italic ? TextAttributes.ITALIC : 0) |
  (underline ? TextAttributes.UNDERLINE : 0);

export const TerminalOutput = ({ text, color }: { text: string; color: string }) => {
  const hex = useHex();

  return (
    <text fg={color} wrapMode="word">
      {terminalSpans(text, hex).map((span, index) => (
        <span key={index} fg={span.color ?? color} attributes={attributesOf(span)}>
          {span.text}
        </span>
      ))}
    </text>
  );
};
