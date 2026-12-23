const DIM = '\u001b[2m';
const GREEN = '\u001b[32m';
const RESET = '\u001b[0m';

export const PLAYED_FOLDER = '~/test-chambers';

const PROMPT = `\u001b[34m${PLAYED_FOLDER}${RESET} ${DIM}on${RESET} \u001b[35mmain${RESET}\r\n${GREEN}❯${RESET} `;

const TESTS = [
  ['src/chambers.test.ts', ['shows a chamber in test as In test', 'counts the chambers in test']],
  ['src/board.test.ts', ['gives the chamber in test the full width', 'keeps chamber 09 closed']],
  ['src/login.test.ts', ['falls back to / when next is missing', 'keeps an explicit next path']],
] as const;

const TEST_RUN = [
  `\u001b[1mbun test${RESET} ${DIM}v1.5.0 (9749a871a)${RESET}\r\n`,
  ...TESTS.flatMap(([file, names]) => [
    `\r\n${file}:\r\n`,
    ...names.map((name) => `${GREEN}✓${RESET} ${name}\r\n`),
  ]),
  `\r\n${GREEN} 6 pass${RESET}\r\n${DIM} 0 fail${RESET}\r\nRan 6 tests across 3 files. ${DIM}[31.00ms]${RESET}\r\n`,
];

const STEP_MS = 90;

export const createPlayedTerminal = (show: (text: string) => void) => {
  let line = '';

  const run = async (command: string) => {
    if (command === 'bun test') {
      for (const part of TEST_RUN) {
        show(part);
        await Bun.sleep(STEP_MS);
      }
    }

    show(PROMPT);
  };

  return {
    start: () => show(PROMPT),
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
