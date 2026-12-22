import type { CliColor, CliColors } from '@visor/cli-shared/theme/colors';

const COLORS = /\p{Control}\[([0-9;]*)m/gu;

const NORMAL: CliColor[] = ['muted', 'error', 'success', 'warn', 'blue', 'purple', 'info', 'text'];

const CUBE = [0, 95, 135, 175, 215, 255];

export type TerminalLook = {
  color?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
};

export type TerminalSpan = TerminalLook & { text: string };

const rgb = (...parts: number[]) =>
  `#${parts.map((part) => (part & 255).toString(16).padStart(2, '0')).join('')}`;

const indexed = (hex: CliColors, index: number) => {
  if (index < 16) return hex[NORMAL[index % 8] ?? 'text'];

  if (index >= 232) {
    const gray = 8 + (index - 232) * 10;

    return rgb(gray, gray, gray);
  }

  const at = index - 16;

  return rgb(CUBE[Math.floor(at / 36)] ?? 0, CUBE[Math.floor(at / 6) % 6] ?? 0, CUBE[at % 6] ?? 0);
};

const TURNS: Record<number, TerminalLook> = {
  1: { bold: true },
  2: { dim: true },
  3: { italic: true },
  4: { underline: true },
  22: { bold: false, dim: false },
  23: { italic: false },
  24: { underline: false },
  39: { color: undefined },
};

const extended = (hex: CliColors, codes: readonly number[]) => {
  const [mode, ...rest] = codes;

  if (mode === 5) return { color: indexed(hex, rest[0] ?? 0), used: 2 };

  return mode === 2 ? { color: rgb(...rest.slice(0, 3)), used: 4 } : { used: codes.length };
};

const turned = (hex: CliColors, look: TerminalLook, codes: readonly number[]) => {
  let next = look;

  for (let at = 0; at < codes.length; at += 1) {
    const code = codes[at] ?? 0;

    if (code === 0) next = {};
    else if (code === 38 || code === 48) {
      const { color, used } = extended(hex, codes.slice(at + 1));

      if (code === 38) next = { ...next, color };

      at += used;
    } else if (code >= 30 && code <= 37) next = { ...next, color: indexed(hex, code - 30) };
    else if (code >= 90 && code <= 97) next = { ...next, color: indexed(hex, code - 82) };
    else next = { ...next, ...TURNS[code] };
  }

  return next;
};

export const terminalSpans = (text: string, hex: CliColors): TerminalSpan[] => {
  const spans: TerminalSpan[] = [];
  let look: TerminalLook = {};
  let at = 0;

  const add = (from: string) => {
    const shown = Bun.stripANSI(from);

    if (shown) spans.push({ ...look, text: shown });
  };

  for (const found of text.matchAll(COLORS)) {
    add(text.slice(at, found.index));

    look = turned(hex, look, (found[1] || '0').split(';').map(Number));
    at = found.index + found[0].length;
  }

  add(text.slice(at));

  return spans;
};
