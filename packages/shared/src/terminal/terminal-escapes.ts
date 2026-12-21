const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

// oxlint-disable-next-line visor/comments -- @pierre/highlights' ansi lexer removes these same sequences
// The sequences @pierre/highlights drops from `ansi` text (CSI, OSC to BEL or ST, and two-byte
// escapes), an ESC none of them follow, and the carriage return of a CRLF, so plain text lines up
// with its colored runs.
const ESCAPES = new RegExp(
  `${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BEL}${ESC}\\n]*(?:${BEL}|${ESC}\\\\)|[ -/]*[0-~])?|\\r(?=\\n)`,
  'g',
);

export const withoutTerminalEscapes = (text: string) =>
  text.includes(ESC) || text.includes('\r') ? text.replaceAll(ESCAPES, '') : text;
