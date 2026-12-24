import { DEVBOX, MAC_MINI } from '../linked';
import { OPEN_TICKET_FILES } from '../open-ticket';

export const OVEN_FILES = {
  'src/oven.ts': `const OVEN = 'http://cake-oven:4100';
const TIMEOUT_MS = 30_000;

/** Bakes a chamber's cake. An oven that takes too long leaves the chamber without one. */
export const bakeCake = async (chamber: string) => {
  const response = await fetch(\`\${OVEN}/chambers/\${chamber}\`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);

  return response?.ok ?? false;
};
`,
};

export const API_FILES = {
  'src/oven.ts': `const OVEN = 'http://cake-oven:4100';
const TIMEOUT_MS = 30_000;
const TRIES = 3;

const bakeOnce = async (chamber: string) => {
  const response = await fetch(\`\${OVEN}/chambers/\${chamber}\`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);

  return response?.ok ?? false;
};

/** Bakes a chamber's cake, and tries again when the oven takes too long. */
export const bakeCake = async (chamber: string) => {
  for (let tried = 0; tried < TRIES; tried += 1) {
    if (await bakeOnce(chamber)) return true;
  }

  return false;
};
`,
};

const late = (file: 'src/board.ts' | 'src/board.test.ts') =>
  OPEN_TICKET_FILES[file].replaceAll('Cake missing', 'Cake is late');

const FRONT_END_FILES = {
  'src/board.ts': late('src/board.ts'),
  'src/board.test.ts': late('src/board.test.ts'),
};

export type MachinePart = {
  title: string;
  brief: string;
  instance: string;
  branch: string;
  commit: string;
  files: Record<string, string>;
  answer: string;
  workMs: number;
};

export const MACHINE_PARTS: MachinePart[] = [
  {
    title: 'API: try the oven again',
    brief:
      'Chamber 09 has no cake because the oven timed out once. Make bakeCake in src/oven.ts try up to three times. The board and the docs are separate parts.',
    instance: MAC_MINI.url,
    branch: 'api-try-the-oven-again',
    commit: 'Try the oven again when it times out',
    files: API_FILES,
    answer: 'The oven gets three tries now.',
    workMs: 3000,
  },
  {
    title: 'Front-end: say the cake is late',
    brief:
      'The chamber board says Cake missing while the oven is still trying. Make it say Cake is late in src/board.ts. The oven and the docs are separate parts.',
    instance: DEVBOX.url,
    branch: 'front-end-say-the-cake-is-late',
    commit: 'Say the cake is late while the oven tries again',
    files: FRONT_END_FILES,
    answer: 'The board says the cake is late, not missing.',
    workMs: 4500,
  },
];

export const DOCS_PART = {
  title: 'Docs: what a slow oven does',
  brief:
    'Write docs/oven.md: what happens to a chamber when the oven is slow, and how to restart it. The oven and the board are separate parts.',
  branch: 'docs-slow-oven',
  path: 'docs/oven.md',
  content: `# The cake oven

A slow oven gets three tries of 30 seconds each. Until one works, the board says the cake is late.

If all three fail, restart it:

\`\`\`sh
bun run oven:restart
\`\`\`
`,
  answer: '`docs/oven.md` says what a slow oven does.',
};
