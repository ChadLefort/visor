interface Line {
  at: number;
  line: string;
}

interface Close {
  at: number;
  close: 'left' | 'right';
}

const START: Line = { at: 0, line: 'Drag a ticket from the board into a tab' };

const LINES: Line[] = [
  START,
  { at: 5.4, line: 'Start it with one click' },
  { at: 10.6, line: 'The agent opens the page beside it' },
  { at: 14.4, line: 'Click what looks wrong and say so' },
  { at: 20.9, line: 'Pull the divider to see it on a phone' },
  { at: 24, line: 'The workflow tests it and opens the pull request' },
  { at: 27.3, line: 'Drag a pane to swap it' },
  { at: 30.3, line: 'Huh, the cake is missing' },
  { at: 32.2, line: 'Open a whole Rex session in a tab' },
  { at: 38.2, line: "Swap what's in a pane with ⌥⌘R" },
  { at: 43, line: 'Maximize it to read the diff' },
  { at: 50.8, line: 'Merge it right there' },
];

const FIRST: Close = { at: 0, close: 'left' };

const CLOSES: Close[] = [
  FIRST,
  { at: 5, close: 'right' },
  { at: 7, close: 'left' },
  { at: 11, close: 'right' },
  { at: 15.7, close: 'left' },
  { at: 18.3, close: 'right' },
  { at: 24.2, close: 'left' },
  { at: 34.4, close: 'right' },
  { at: 38.4, close: 'left' },
  { at: 40.3, close: 'right' },
  { at: 43.4, close: 'left' },
  { at: 47.6, close: 'right' },
  { at: 50.7, close: 'left' },
];

export const PANES_REST = 20.5;

const now = <T extends { at: number }>(steps: T[], t: number) =>
  steps.findLast(({ at }) => t >= at);

export const lineAt = (t: number) => now(LINES, t) ?? START;

export const closeAt = (t: number) => (now(CLOSES, t) ?? FIRST).close;
