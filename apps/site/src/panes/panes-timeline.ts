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
  { at: 2.2, line: 'Open the browser beside it' },
  { at: 5.2, line: 'Click what looks wrong and say so' },
  { at: 13.7, line: 'Run the tests right there' },
];

const FIRST: Close = { at: 0, close: 'left' };

const CLOSES: Close[] = [
  FIRST,
  { at: 3.8, close: 'right' },
  { at: 7.4, close: 'left' },
  { at: 9.9, close: 'right' },
];

export const PANES_REST = 6;

const now = <T extends { at: number }>(steps: T[], t: number) =>
  steps.findLast(({ at }) => t >= at);

export const lineAt = (t: number) => now(LINES, t) ?? START;

export const closeAt = (t: number) => (now(CLOSES, t) ?? FIRST).close;
