import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import { DEMO_REPO, openedPulls } from './github';
import type { DemoCard } from './integrations';
import { DEMO_JIRA_BOARD } from './jira-boards';
import { git } from './workspace';

export const OPEN_TICKET = 'TEST-436';
export const OPEN_TICKET_PULL = 135;

/** The demo's board with Done on it and without the column before, so a window shows all of it. */
export const OPEN_TICKET_BOARD: JiraBoard = {
  ...DEMO_JIRA_BOARD,
  stages: { ...DEMO_JIRA_BOARD.stages, '10006': 'merged' },
  columns: DEMO_JIRA_BOARD.columns.filter(({ name }) => name !== 'Ready to Release'),
};

/** What else is on it, so no column looks empty. */
export const OPEN_TICKET_CARDS: DemoCard[] = [
  ['TEST-456', 'Label the emergency exits in every chamber', 'To Do', 'greg'],
  ['TEST-457', 'Show how long a test subject has waited', 'To Do', 'caroline'],
  ['TEST-458', 'Let a chamber be booked for a whole morning', 'To Do'],
  ['TEST-459', 'Warn when a companion cube leaves its chamber', 'In Progress', 'doug'],
  ['TEST-460', 'Sort chambers by the next free slot', 'In Progress', 'greg'],
  ['TEST-461', 'Load chamber photos only when they are seen', 'Code Review', 'doug'],
  ['TEST-462', 'Read the safety briefing aloud', 'Code Review', 'caroline'],
  ['TEST-463', 'Keep the filter when a tester comes back', 'Code Review', 'cave'],
  ['TEST-464', 'Print a chamber plan on one page', 'In QA', 'greg'],
  ['TEST-465', 'Count portals per test, not per chamber', 'QA Passed', 'cave'],
  ['TEST-466', 'Show the turret count on the chamber card', 'Done', 'doug'],
  ['TEST-467', 'Send the results as soon as a test ends', 'Done', 'caroline'],
  ['TEST-468', 'Fix the clock in the observation room', 'Done', 'greg'],
];

/** The board's code as the ticket finds it, in the demo's repository from its first commit. */
export const OPEN_TICKET_FILES = {
  'src/chambers.ts': `export type Chamber = {
  id: string;
  state: 'ready' | 'testing' | 'cleaning';
  cakeMissing?: boolean;
};

export const chamberStatus = ({ state, cakeMissing }: Chamber) => {
  if (cakeMissing) return undefined;
  return state === 'testing' ? 'In test' : state === 'cleaning' ? 'Being cleaned' : 'Ready';
};

/** The order the board shows its chambers in. */
export const boardOrder = (a: Chamber, b: Chamber) => a.id.localeCompare(b.id);
`,
  'src/board.ts': `import { boardOrder, chamberStatus } from './chambers';
import type { Chamber } from './chambers';

export type BoardChamber = Chamber & { note: string };

/** As wide as .chamber in styles/site.css. */
const CARD_WIDTH = 340;

/** The chamber board, as the page and the lobby screens show it. */
export const renderBoard = (chambers: BoardChamber[]) => {
  const width = chambers.length * CARD_WIDTH;
  let cards = '';

  for (const chamber of chambers.toSorted(boardOrder)) {
    const status = chamberStatus(chamber);

    if (status) {
      cards += \`<article class="chamber chamber-\${chamber.state}">\`;
    } else {
      cards += '<article class="chamber chamber-missing">';
    }

    cards += \`<h2>Chamber \${chamber.id}</h2>\`;
    cards += \`<p class="state">\${status ?? 'Cake missing'}</p>\`;
    cards += \`<p>\${chamber.note}</p>\`;
    cards += '</article>';
  }

  return \`<section class="chamber-grid" style="min-width: \${width}px" aria-label="Chambers">\${cards}</section>\`;
};
`,
};

const BRANCH = `${OPEN_TICKET}-chamber-board-on-phones`;

const step = (say: string, name: string, args: Parameters<typeof fauxToolCall>[1]) => ({
  say,
  call: () => fauxToolCall(name, args),
});

const BOARD_TEST = `import { expect, it } from 'bun:test';

import { renderBoard } from './board';
import type { BoardChamber } from './board';

const CHAMBERS: BoardChamber[] = [
  { id: '09', state: 'cleaning', note: 'No cake', cakeMissing: true },
  { id: '07', state: 'cleaning', note: 'Back in 20 min' },
  { id: '04', state: 'testing', note: 'Subject: Chell, 12 min in' },
  { id: '01', state: 'ready', note: 'Floor panels calibrated' },
];

const shownIn = (board: string) =>
  [...board.matchAll(/Chamber (\\d+)/g)].map(([, id]) => id);

it('puts chambers in test first', () => {
  expect(shownIn(renderBoard(CHAMBERS))[0]).toBe('04');
});

it('shows where the cake is missing', () => {
  const board = renderBoard(CHAMBERS);

  expect(board).toContain('chamber-missing');
  expect(board).toContain('Cake missing');
});
`;

const GRID = [
  {
    oldText:
      '.chamber-grid {\n  display: flex;\n  gap: var(--gap);\n}\n\n.chamber {\n  width: 340px;\n  padding: 16px;',
    newText:
      '.chamber-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));\n  gap: var(--gap);\n}\n\n.chamber {\n  min-width: 0;\n  padding: 16px;',
  },
  {
    oldText: '@media (max-width: 960px) {',
    newText:
      '@media (max-width: 480px) {\n  .chamber-grid {\n    gap: 12px;\n  }\n\n  .chamber {\n    padding: 12px;\n  }\n}\n\n@media (max-width: 960px) {',
  },
];

const IN_TEST_FIRST = {
  oldText:
    '/** The order the board shows its chambers in. */\nexport const boardOrder = (a: Chamber, b: Chamber) => a.id.localeCompare(b.id);',
  newText: `/** Chambers in test come first, the others by their number. */
export const boardOrder = (a: Chamber, b: Chamber) =>
  Number(b.state === 'testing') - Number(a.state === 'testing') ||
  a.id.localeCompare(b.id);`,
};

const CARDS = [
  {
    oldText: `/** As wide as .chamber in styles/site.css. */
const CARD_WIDTH = 340;

/** The chamber board, as the page and the lobby screens show it. */`,
    newText: `const card = (chamber: BoardChamber) => {
  const status = chamberStatus(chamber);
  const state = status ? chamber.state : 'missing';

  return \`
    <article class="chamber chamber-\${state}">
      <h2>Chamber \${chamber.id}</h2>
      <p class="state">\${status ?? 'Cake missing'}</p>
      <p>\${chamber.note}</p>
    </article>\`;
};

/**
 * The chamber board, as the page and the lobby screens show it. The
 * stylesheet decides how many cards fit in a row.
 */`,
  },
  {
    oldText: `  const width = chambers.length * CARD_WIDTH;
  let cards = '';

  for (const chamber of chambers.toSorted(boardOrder)) {
    const status = chamberStatus(chamber);

    if (status) {
      cards += \`<article class="chamber chamber-\${chamber.state}">\`;
    } else {
      cards += '<article class="chamber chamber-missing">';
    }

    cards += \`<h2>Chamber \${chamber.id}</h2>\`;
    cards += \`<p class="state">\${status ?? 'Cake missing'}</p>\`;
    cards += \`<p>\${chamber.note}</p>\`;
    cards += '</article>';
  }

  return \`<section class="chamber-grid" style="min-width: \${width}px" aria-label="Chambers">\${cards}</section>\`;`,
    newText: `  const cards = chambers.toSorted(boardOrder).map(card);

  return \`
    <section class="chamber-grid" aria-label="Chambers">
      \${cards.join('')}
    </section>\`;`,
  },
];

const FULL_WIDTH = [
  {
    oldText: 'const card = (chamber: BoardChamber) => {',
    newText: `/** The columns a card takes. One in test has the row to itself. */
const COLUMNS: Record<Chamber['state'], string> = {
  testing: '1 / -1',
  cleaning: 'auto',
  ready: 'auto',
};

const card = (chamber: BoardChamber) => {`,
  },
  {
    oldText: `  const state = status ? chamber.state : 'missing';

  return \`
    <article class="chamber chamber-\${state}">`,
    newText: `  const state = status ? chamber.state : 'missing';
  const style = \`grid-column: \${COLUMNS[chamber.state]}\`;

  return \`
    <article class="chamber chamber-\${state}" style="\${style}">`,
  },
];

export const BOARD_HOST = 'chamber-board.localhost';

const boardAddress = (siteOrigin: string) =>
  `http://${BOARD_HOST}:${new URL(siteOrigin).port}/chambers`;

/** The work on the ticket once it is started: short, and seen on its page from the first edit. */
export const openTicketWork = (siteOrigin: string) => ({
  steps: {
    research: [],
    implement: [
      step('Creating the worktree.', 'prepare_workspace', { branch: BRANCH, services: [] }),
      step('Opening the board to see it.', 'screen', {
        action: 'open',
        url: boardAddress(siteOrigin),
      }),
      step('Letting the grid pick its columns.', 'edit', { path: 'styles/site.css', edits: GRID }),
      step('Taking the fixed width out of the cards.', 'edit', {
        path: 'src/board.ts',
        edits: CARDS,
      }),
      step('Adding tests for the board.', 'write', {
        path: 'src/board.test.ts',
        content: BOARD_TEST,
      }),
      step('Chambers in test come first now.', 'edit', {
        path: 'src/chambers.ts',
        edits: [IN_TEST_FIRST],
      }),
    ],
    validate: [step('Running the tests.', 'bash', { command: 'bun test' })],
    review: [step('Reading the diff once more.', 'bash', { command: 'git diff' })],
    publish: [
      {
        say: 'Opened the pull request.',
        call: () => {
          openedPulls.add(OPEN_TICKET_PULL);

          return fauxToolCall('link', {
            kind: 'pull_request',
            target: `https://github.com/${DEMO_REPO}/pull/${OPEN_TICKET_PULL}`,
          });
        },
      },
    ],
  },
  reports: {
    research: {
      outcome: 'completed' as const,
      summary: 'The cards are 340px wide each, so they never fit a phone.',
      skipStages: ['reproduce'],
    },
    branch: { outcome: 'completed' as const, summary: 'The branch is ready.' },
    implement: {
      outcome: 'completed' as const,
      summary: 'The cards share the page now, and stack on a phone with the chamber in test first.',
    },
    validate: { outcome: 'completed' as const, summary: 'All tests pass.' },
    review: { outcome: 'completed' as const, summary: 'The diff is small and reads well.' },
    publish: { outcome: 'completed' as const, summary: 'Opened #135.' },
    babysit: { outcome: 'completed' as const, summary: '#135 is green and approved.' },
  },
  followUp: {
    steps: [
      step('Giving the chamber in test the full width.', 'edit', {
        path: 'src/board.ts',
        edits: FULL_WIDTH,
      }),
    ],
    answer: 'Done. Chamber 04 leads the board and takes the full width.',
  },
});

// A sealed demo has no browser for its agents, so opening a page only answers. Visor's own pane shows
// the page, and has to see the call while it runs.
const SEEN_MS = 500;

export const demoScreen = defineExtension({
  name: 'demo.screen',
  tools: [
    defineTool({
      name: 'screen',
      description: 'Opens a page.',
      parameters: obj({ action: str(), url: str() }),
      execute: async ({ url }) => {
        await Bun.sleep(SEEN_MS);

        return { output: [{ type: 'text', text: `opened ${url}` }] };
      },
    }),
  ],
});

const OTHERS = [
  { id: '01', state: 'ready', note: 'Floor panels calibrated' },
  { id: '04', state: 'testing', note: 'Subject: Chell, 12 min in' },
  { id: '07', state: 'cleaning', note: 'Back in 20 min' },
  { id: '11', state: 'ready', note: 'Light bridge repaired' },
  { id: '12', state: 'ready', note: 'Cubes restocked' },
];

const WITHOUT_CAKE = {
  id: '09',
  state: 'cleaning',
  note: 'The oven timed out',
  cakeMissing: true,
};

const WITH_CAKE = { id: '09', state: 'ready', note: 'Cake delivered' };

const BoardModuleSchema = z.object({ renderBoard: z.custom<(chambers: unknown) => string>() });

/** What the board's own code draws, or nothing while one of its files is half written. */
const drawBoard = async (root: string, chambers: unknown) => {
  const built = await Bun.build({ entrypoints: [join(root, 'src/board.ts')], throw: false });
  const code = await built.outputs[0]?.text();

  if (!built.success || code === undefined) return undefined;

  // A module is only read once under its name, and the board changes.
  const loaded: unknown = await import(`data:text/javascript;base64,${btoa(code)}`);

  return BoardModuleSchema.parse(loaded).renderBoard(chambers);
};

// A page draws no frame while its tab is hidden, so what came in meanwhile waits until somebody looks.
const LIVE = `
const draw = ({ css, board }) => {
  document.getElementById('live').textContent = css;
  document.querySelector('.chamber-grid').outerHTML = board;
};
let opened = false;
new EventSource('/chambers/live').onmessage = ({ data }) => {
  const came = performance.now();
  const run = () => draw(JSON.parse(data));
  requestAnimationFrame(() => {
    const hidden = performance.now() - came > 1000;
    setTimeout(() => {
      if (opened && document.startViewTransition) document.startViewTransition(run);
      else run();
      opened = true;
    }, hidden ? 400 : 0);
  });
};`;

/** The files its pull request changes, in the order they are worth reading. */
const CHANGED = ['src/board.ts', 'styles/site.css', 'src/chambers.ts', 'src/board.test.ts'];

/**
 * The board as its own files have it: the repository's until the ticket has a worktree, and that
 * worktree's from then on, as a dev server started in it would serve them.
 */
export const createBoardPreview = (repository: string) => {
  let root = repository;
  let watchers: FSWatcher[] = [];
  let ninth: object = WITH_CAKE;

  const listeners = new Set<() => void>();
  const styles = () => readFile(join(root, 'styles/site.css'), 'utf8');
  const draw = () => drawBoard(root, [...OTHERS, ninth]);

  const follow = (workspace: string) => {
    root = workspace;

    for (const watcher of watchers) watcher.close();

    watchers = ['styles', 'src'].map((folder) =>
      watch(join(root, folder), () => {
        for (const listener of listeners) listener();
      }),
    );

    for (const listener of listeners) listener();
  };

  const putCake = (chamber: object) => {
    ninth = chamber;

    for (const listener of listeners) listener();
  };

  const page = async () => {
    const [html, css, board] = await Promise.all([
      readFile(join(root, 'chambers.html'), 'utf8'),
      styles(),
      draw(),
    ]);

    const live = `<style id="live">${css}</style><script>${LIVE}</script>`;

    return new Response(
      html
        .replace('<link rel="stylesheet" href="/styles/site.css" />', () => live)
        .replace(/<section class="chamber-grid"[\s\S]*<\/section>/, (markup) => board ?? markup),
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  };

  const changes = (signal: AbortSignal) =>
    new Response(
      new ReadableStream<string>({
        start: (controller) => {
          let sent = '';

          const send = async () => {
            const [css, board] = await Promise.all([styles(), draw()]);
            const data = JSON.stringify({ css, board });

            if (!css || !board || data === sent || signal.aborted) return;

            sent = data;
            controller.enqueue(`data: ${data}\n\n`);
          };

          const listener = () => void send();

          listeners.add(listener);
          signal.addEventListener('abort', () => listeners.delete(listener));
          listener();
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );

  follow(repository);

  return {
    prepared: (branch: string, workspace: string) => {
      if (branch === BRANCH) follow(workspace);
    },
    /** The ticket's worktree, once its work has begun. */
    worktree: () => (root === repository ? undefined : { folder: root, branch: BRANCH }),
    page,
    changes,
    deliverCake: () => putCake(WITH_CAKE),
    missCake: () => putCake(WITHOUT_CAKE),
    /** What its pull request changes, new files included. */
    patch: async () => {
      await git(root, 'add', '--intent-to-add', '.');

      const patches = await Promise.all(
        CHANGED.map((file) => git(root, 'diff', 'main', '--', file)),
      );

      return `${patches.join('\n')}\n`;
    },
    stop: () => {
      for (const watcher of watchers) watcher.close();
    },
  };
};

export type BoardPreview = ReturnType<typeof createBoardPreview>;
