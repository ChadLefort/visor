export type AnsiSegment = {
  text: string;
  fg?: string;
  bold?: boolean;
};

const ESC = String.fromCharCode(0x1b);
const ANSI_RE = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');
const ANSI_TOKEN_RE = new RegExp(`${ESC}\\[([0-9;]*)m`, 'g');

const ANSI_PALETTE = [
  '#000000',
  '#cd3131',
  '#0dbc79',
  '#e5e510',
  '#2472c8',
  '#bc3fbc',
  '#11a8cd',
  '#e5e5e5',
  '#666666',
  '#f14c4c',
  '#23d18b',
  '#f5f543',
  '#3b8eea',
  '#d670d6',
  '#29b8db',
  '#ffffff',
];

type AnsiStyle = {
  fg?: string;
  bold?: boolean;
};

const toHex = (value: number): string => value.toString(16).padStart(2, '0');

const ansi256ToHex = (code: number): string => {
  if (code < ANSI_PALETTE.length) return ANSI_PALETTE[code];

  if (code >= 232) {
    const channel = 8 + (code - 232) * 10;

    return `#${toHex(channel)}${toHex(channel)}${toHex(channel)}`;
  }

  const normalized = code - 16;
  const levels = [0, 95, 135, 175, 215, 255];
  const r = levels[Math.floor(normalized / 36) % 6];
  const g = levels[Math.floor(normalized / 6) % 6];
  const b = levels[normalized % 6];

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

const mapAnsiColorCode = (code: number): string | undefined => {
  if (code >= 30 && code <= 37) return ANSI_PALETTE[code - 30];

  if (code >= 90 && code <= 97) return ANSI_PALETTE[8 + (code - 90)];

  return undefined;
};

const resetAnsiStyle = (style: AnsiStyle) => {
  style.fg = undefined;
  style.bold = false;
};

const applyStandardSgrCode = (style: AnsiStyle, code: number) => {
  if (code === 0) {
    resetAnsiStyle(style);

    return true;
  }

  if (code === 1) {
    style.bold = true;

    return true;
  }

  if (code === 22) {
    style.bold = false;

    return true;
  }

  if (code === 39) {
    style.fg = undefined;

    return true;
  }

  const mappedColor = mapAnsiColorCode(code);

  if (mappedColor) {
    style.fg = mappedColor;

    return true;
  }

  return false;
};

const applyExtendedAnsiColor = (style: AnsiStyle, codes: number[], index: number) => {
  const mode = codes[index + 1];

  if (mode === 5) {
    const colorCode = codes[index + 2];

    if (colorCode !== undefined) {
      style.fg = ansi256ToHex(colorCode);
    }

    return index + 2;
  }

  if (mode === 2) {
    const [red, green, blue] = [codes[index + 2], codes[index + 3], codes[index + 4]];

    if (red !== undefined && green !== undefined && blue !== undefined) {
      style.fg = `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
    }

    return index + 4;
  }

  return index;
};

const applySgrCode = (style: AnsiStyle, codes: number[]) => {
  if (codes.length === 0) {
    resetAnsiStyle(style);

    return;
  }

  for (let index = 0; index < codes.length; index++) {
    const code = codes[index];

    if (applyStandardSgrCode(style, code)) continue;

    if (code === 38) {
      index = applyExtendedAnsiColor(style, codes, index);
    }
  }
};

const pushSegment = (segments: AnsiSegment[], text: string, style: AnsiStyle) => {
  if (!text) return;

  const previous = segments[segments.length - 1];

  if (previous && previous.fg === style.fg && previous.bold === style.bold) {
    previous.text += text;

    return;
  }

  segments.push({
    text,
    fg: style.fg,
    bold: style.bold,
  });
};

export const stripAnsi = (text: string): string => text.replace(ANSI_RE, '');

export const parseAnsiSegments = (text: string): AnsiSegment[] => {
  const segments: AnsiSegment[] = [];
  const style: AnsiStyle = {};

  let lastIndex = 0;

  for (const match of text.matchAll(ANSI_TOKEN_RE)) {
    const index = match.index ?? 0;

    pushSegment(segments, text.slice(lastIndex, index), style);

    const sgrCodes = match[1]
      .split(';')
      .filter((code) => code.length > 0)
      .map((code) => Number.parseInt(code, 10))
      .filter((code) => !Number.isNaN(code));

    applySgrCode(style, sgrCodes);
    lastIndex = index + match[0].length;
  }

  pushSegment(segments, text.slice(lastIndex), style);

  return segments;
};
