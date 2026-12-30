const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

// oxlint-disable-next-line visor/comments -- drops what @pierre/highlights' ansi lexer does, plus stray ESCs and a CRLF's carriage return, so plain text lines up with its colored runs
const ESCAPES = new RegExp(
  `${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BEL}${ESC}\\n]*(?:${BEL}|${ESC}\\\\)|[ -/]*[0-~])?|\\r(?=\\n)`,
  'g',
);

export const withoutTerminalEscapes = (text: string) =>
  text.includes(ESC) || text.includes('\r') ? text.replaceAll(ESCAPES, '') : text;
