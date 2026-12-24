import { ghFailure } from '~/server/github/failures';

const FILES = 300;
const THREADS = 80;
const PAGE = 100;

export const LARGE_PULL = 1300;

export const OVERSIZE_PULL = 1301;

const LINES: Record<number, number> = { [LARGE_PULL]: 60, [OVERSIZE_PULL]: 100 };

type FileStatus = 'added' | 'removed' | 'modified';

const statusOf = (index: number): FileStatus =>
  index % 10 === 3 ? 'added' : index % 10 === 7 ? 'removed' : 'modified';

const pathOf = (index: number) => `src/chambers/wing-${Math.floor(index / 20)}/chamber-${index}.ts`;

const MARKS: Record<FileStatus, readonly string[]> = {
  added: ['+'],
  removed: ['-'],
  modified: [' ', ' ', ' ', '-', '+', ' '],
};

const largeFile = (index: number, lines: number) => {
  const status = statusOf(index);
  const marks = MARKS[status];

  const body = Array.from({ length: lines }, (_, line) => {
    const mark = marks[line % marks.length] ?? ' ';

    return `${mark}export const light${line} = lamp({ chamber: ${index}, level: ${mark === '-' ? 40 : 80} });`;
  });

  const additions = body.filter((line) => line.startsWith('+')).length;
  const deletions = body.filter((line) => line.startsWith('-')).length;
  const before = lines - additions;
  const after = lines - deletions;

  return {
    filename: pathOf(index),
    status,
    additions,
    deletions,
    patch: [`@@ -${before ? 1 : 0},${before} +${after ? 1 : 0},${after} @@`, ...body].join('\n'),
  };
};

type LargeFile = ReturnType<typeof largeFile>;

const MODES: Record<FileStatus, readonly string[]> = {
  added: ['new file mode 100644'],
  removed: ['deleted file mode 100644'],
  modified: [],
};

const fileDiff = ({ filename, status, patch }: LargeFile) =>
  [
    `diff --git a/${filename} b/${filename}`,
    ...MODES[status],
    'index 1111111..2222222',
    `--- ${status === 'added' ? '/dev/null' : `a/${filename}`}`,
    `+++ ${status === 'removed' ? '/dev/null' : `b/${filename}`}`,
    patch,
  ].join('\n');

const filesOf = (number: number) =>
  Array.from({ length: LINES[number] ? FILES : 0 }, (_, index) =>
    largeFile(index, LINES[number] ?? 0),
  );

export const largePullSize = (number: number) => {
  const files = filesOf(number);

  return {
    additions: files.reduce((total, file) => total + file.additions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
    changedFiles: files.length,
  };
};

export const largePullDiff = (number: number) => {
  if (number === OVERSIZE_PULL) {
    throw ghFailure({
      code: 1,
      signal: null,
      overLimit: false,
      stderr:
        'could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000)',
    });
  }

  return number === LARGE_PULL ? `${filesOf(number).map(fileDiff).join('\n')}\n` : undefined;
};

export const largePullFilePages = (path = '') => {
  const files = filesOf(Number(/\/pulls\/(\d+)\/files\?/.exec(path)?.[1]));

  return files.length
    ? JSON.stringify(
        Array.from({ length: Math.ceil(files.length / PAGE) }, (_, page) =>
          files.slice(page * PAGE, (page + 1) * PAGE),
        ),
      )
    : undefined;
};

export const largePullRemarks = (number: number) =>
  LINES[number]
    ? Array.from({ length: THREADS }, (_, index) => ({
        path: pathOf(index * 3 + (statusOf(index * 3) === 'removed' ? 1 : 0)),
        line: 5 + (index % 5),
        body: `Is lamp ${index} bright enough for the cameras?`,
      }))
    : undefined;
