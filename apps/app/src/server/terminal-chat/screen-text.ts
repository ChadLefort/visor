export const ESC = String.fromCharCode(0x1b);
// oxlint-disable-next-line visor/comments -- Rex's VT format draws spaces and jumps as cursor moves
// Rex's VT format draws runs of spaces as cursor moves, and a jump to another position separates
// text, so both become spaces before the escapes are stripped.
const CURSOR_MOVE = new RegExp(`${ESC}\\[(?:(\\d*)C|[\\d;]*[Hf])`, 'g');

export const screenText = (vt: string) =>
  Bun.stripANSI(vt.replace(CURSOR_MOVE, (_move, count) => ' '.repeat(Number(count || 1))));
