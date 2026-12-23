interface Line {
  at: number;
  line: string;
}

interface Close {
  at: number;
  close: 'left' | 'right';
}

const START: Line = { at: 0, line: 'Start with a chat' };

const LINES: Line[] = [
  START,
  { at: 0.7, line: 'Open the browser beside it' },
  { at: 3.2, line: 'Click what looks wrong and say so' },
  { at: 9.8, line: 'Run the tests right there' },
];

const FIRST: Close = { at: 0, close: 'left' };

const CLOSES: Close[] = [
  FIRST,
  { at: 1.8, close: 'right' },
  { at: 5.6, close: 'left' },
  { at: 8, close: 'right' },
];

export const PANES_REST = 5;

const now = <T extends { at: number }>(steps: T[], t: number) =>
  steps.findLast(({ at }) => t >= at);

export const lineAt = (t: number) => now(LINES, t) ?? START;

export const closeAt = (t: number) => (now(CLOSES, t) ?? FIRST).close;
