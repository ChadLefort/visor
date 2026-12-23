const DIM = '\u001b[2m';
const GREEN = '\u001b[32m';
const RESET = '\u001b[0m';

export const PLAYED_FOLDER = '~/test-chambers';

const promptOf = (folder: string, branch: string) =>
  `\u001b[34m${folder}${RESET} ${DIM}on${RESET} \u001b[35m${branch}${RESET}\r\n${GREEN}❯${RESET} `;

const TESTS = [
  ['src/chambers.test.ts', ['shows a chamber in test as In test', 'counts the chambers in test']],
  ['src/board.test.ts', ['puts chambers in test first', 'shows where the cake is missing']],
  ['src/login.test.ts', ['falls back to / when next is missing', 'keeps an explicit next path']],
] as const;

const testRun = (rounds: number, took: string) => [
  `\u001b[1mbun test${RESET} ${DIM}v1.5.0 (9749a871a)${RESET}\r\n`,
  ...TESTS.flatMap(([file, names]) => [
    `\r\n${file}:\r\n`,
    ...Array.from({ length: rounds }, () => names)
      .flat()
      .map((name) => `${GREEN}✓${RESET} ${name}\r\n`),
  ]),
  `\r\n${GREEN} ${rounds * 6} pass${RESET}\r\n${DIM} 0 fail${RESET}\r\nRan ${rounds * 6} tests across 3 files. ${DIM}[${took}]${RESET}\r\n`,
];

const TEST_RUNS: Record<string, string[]> = {
  'bun test': testRun(1, '31.00ms'),
  // Keeps printing for about 40 seconds.
  'bun test --rerun-each 75': testRun(75, '40.62s'),
};

const STEP_MS = 90;

type PlayedCommands = {
  /** The worktree's branch, for a terminal that stands in one. */
  branch?: string;
  /** What each command prints, a step at a time. */
  commands?: Record<string, string[]>;
  stepMs?: number;
  ran?: (command: string) => void;
};

export const createPlayedTerminal = (
  show: (text: string) => void,
  { branch, commands = TEST_RUNS, stepMs = STEP_MS, ran }: PlayedCommands = {},
) => {
  // A worktree's folder is named for its branch, so the prompt names the repository there.
  const prompt = branch ? promptOf('test-chambers', branch) : promptOf(PLAYED_FOLDER, 'main');
  let line = '';

  const run = async (command: string) => {
    for (const [index, part] of (commands[command] ?? []).entries()) {
      if (index > 0) await Bun.sleep(stepMs);

      show(part);
    }

    ran?.(command);
    show(prompt);
  };

  return {
    start: () => show(prompt),
    type: (data: string) => {
      for (const key of data) {
        if (key === '\r') {
          show('\r\n');
          void run(line.trim());
          line = '';
        } else if (key === '\u007f') {
          if (line) show('\b \b');

          line = line.slice(0, -1);
        } else if (key >= ' ') {
          line += key;
          show(key);
        }
      }
    },
  };
};
