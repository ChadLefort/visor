import { existsSync } from 'node:fs';
import { copyFile, mkdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { worktreeRecord } from '@visor/shared/git/worktree-record.node';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import type { RepositoryProvider } from '~/server/repositories/repositories';
import { listWorktrees } from '~/server/repositories/worktrees';
import type { Application } from '~/server/runtime/application';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

import { LOOK_FILES, LOOK_HEAD } from './chamber-site/look';
import type { Files } from './stories/story';
import { ownVm } from './vms';

export const CHAMBERS_MOCKUP = join(import.meta.dir, 'assets/chambers-mobile.png');

export const shareChamberMockup = async (conversations: Application['conversations']) =>
  conversations.message(
    'TEST-436',
    'Rick sent this phone mockup. Can you match it?',
    'followUp',
    'demo-owner-mockup',
    [{ mimeType: 'image/png', data: (await Bun.file(CHAMBERS_MOCKUP).bytes()).toBase64() }],
  );

const gitWith = async (cwd: string, env: Record<string, string>, ...args: string[]) => {
  // oxlint-disable-next-line visor/comments
  // Bun.spawn otherwise passes the environment Bun started with, not the demo's HOME and Git setup.
  const child = Bun.spawn(['git', ...args], {
    cwd,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  // oxlint-disable-next-line react-doctor/async-defer-await -- Stdout drains before waiting on exit so a full pipe can't stall the child.
  const output = await new Response(child.stdout).text();

  if ((await child.exited) !== 0) {
    throw new Error(`git ${args[0]} failed: ${await new Response(child.stderr).text()}`);
  }

  return output.trim();
};

export const git = (cwd: string, ...args: string[]) => gitWith(cwd, {}, ...args);

const FILES: Record<string, string> = {
  'README.md':
    '# Test Chambers\n\nThe Test Chambers storefront: the home, chamber board and sign-in pages and their scripts.\n',
  'AGENTS.md': '# Test Chambers\n\nRun `bun test` before finishing. Keep pages accessible.\n',
  'index.html':
    '<!doctype html>\n<html lang="en">\n  <head>\n    <title>Test Chambers</title>\n  </head>\n  <body>\n    <main>\n      <h1>Welcome</h1>\n      <a href="/login">Log on</a>\n    </main>\n  </body>\n</html>\n',
  'src/greeting.ts':
    'export const greeting = (name: string) => `Hello, ${name}`;\n\nexport const farewell = (name: string) => `Goodbye, ${name}`;\n',
  'src/login.ts': "export const redirectAfterLogin = (next: string | null) => next ?? '/login';\n",
  'chambers.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Chamber status · Test Chambers</title>
    ${LOOK_HEAD}
    <link rel="stylesheet" href="/styles/site.css" />
  </head>
  <body>
    <header class="site-header">
      <a class="logo" href="/">Test Chambers</a>
      <nav aria-label="Main">
        <a href="/docs">Docs</a>
        <a href="/chambers" aria-current="page">Chambers</a>
        <a href="/login">Log on</a>
      </nav>
    </header>
    <main>
      <h1>Chamber status</h1>
      <p class="lede">6 chambers · 1 in test</p>
      <section class="chamber-grid" aria-label="Chambers">
        <article class="chamber chamber-ready">
          <h2>Chamber 01</h2>
          <p class="state">Ready</p>
          <p>Floor panels calibrated</p>
        </article>
        <article class="chamber chamber-testing">
          <h2>Chamber 04</h2>
          <p class="state">In test</p>
          <p>Subject: Chell, 12 min in</p>
        </article>
        <article class="chamber chamber-cleaning">
          <h2>Chamber 07</h2>
          <p class="state">Being cleaned</p>
          <p>Back in 20 min</p>
        </article>
        <article class="chamber chamber-missing">
          <h2>Chamber 09</h2>
          <p class="state">Cake missing</p>
          <p>Closed until it’s found</p>
        </article>
        <article class="chamber chamber-ready">
          <h2>Chamber 11</h2>
          <p class="state">Ready</p>
          <p>Light bridge repaired</p>
        </article>
        <article class="chamber chamber-ready">
          <h2>Chamber 12</h2>
          <p class="state">Ready</p>
          <p>Cubes restocked</p>
        </article>
      </section>
    </main>
  </body>
</html>
`,
  ...LOOK_FILES,
  'styles/site.css': `:root {
  --gap: 16px;
  --brand: var(--blue);
  --alert: var(--red);
}

main {
  max-width: 1480px;
  margin: 0 auto;
  padding: 40px 24px;
}

h1 {
  margin: 0;
}

.chamber-grid {
  display: flex;
  gap: var(--gap);
}

.chamber {
  width: 340px;
  padding: 16px;
}

.chamber-testing {
  border-color: var(--brand);
}

.chamber-missing {
  border-color: var(--alert);
}

@media (max-width: 960px) {
  main {
    padding: 20px 16px;
  }
}
`,
  'src/chambers.ts': `export type Chamber = { id: string; state: 'ready' | 'testing' | 'cleaning' };
export const chamberStatus = ({ id, state }: Chamber) => {
  if (id === '09') return undefined;
  return state === 'testing' ? 'In test' : state === 'cleaning' ? 'Being cleaned' : 'Ready';
};
`,
  'src/chambers.test.ts': `import { expect, it } from 'bun:test';

import { chamberStatus } from './chambers';

it('shows a chamber in test as In test', () => {
  expect(chamberStatus({ id: '04', state: 'testing' })).toBe('In test');
});
`,
};

const PEOPLE = {
  chell: ['Chell Johnson', 'chell.johnson@aperture.example'],
  doug: ['Doug Rattmann', 'doug.rattmann@aperture.example'],
  cave: ['Cave Johnson', 'cave.johnson@aperture.example'],
} as const;

type Change = {
  on: string;
  by: keyof typeof PEOPLE;
  at: string;
  message: string;
  files: Record<string, string>;
};

const signed = ({ by, at }: Pick<Change, 'by' | 'at'>) => {
  const [name, email] = PEOPLE[by];

  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_DATE: at,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_COMMITTER_DATE: at,
  };
};

const writeFiles = async (path: string, files: Files) => {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(join(path, file, '..'), { recursive: true });
    await writeFile(join(path, file), content);
  }
};

const commitOn = async (path: string, change: Change) => {
  await git(path, 'switch', '--quiet', change.on);

  await writeFiles(path, change.files);

  await git(path, 'add', '.');
  await gitWith(path, signed(change), 'commit', '--quiet', '--message', change.message);
};

const turrets = (line: string) => `export const turretLine = () => '${line}';\n`;

const HISTORY: (
  | Change
  | { branch: string; from: string }
  | { merge: string; at: string }
  | { tag: string; at: string }
)[] = [
  {
    on: 'main',
    by: 'doug',
    at: '2026-11-13T10:12:00Z',
    message: 'TEST-419: Clean chamber 07 between test subjects',
    files: {
      'src/cleaning.ts':
        "export const cleaningMinutes = (chamber: string) => (chamber === '07' ? 20 : 10);\n",
    },
  },
  {
    on: 'main',
    by: 'chell',
    at: '2026-11-14T15:40:00Z',
    message: 'TEST-422: List the cake once on the rewards page',
    files: { 'src/rewards.ts': "export const rewards = ['cake'];\n" },
  },
  {
    on: 'main',
    by: 'cave',
    at: '2026-11-15T09:00:00Z',
    message: 'Release 2.4.0',
    files: { 'CHANGELOG.md': '# Changelog\n\n## 2.4.0\n\n- The cake is listed once.\n' },
  },
  { tag: 'v2.4.0', at: '2026-11-15T09:05:00Z' },
  { branch: 'TEST-440-turret-voice-lines', from: 'main' },
  {
    on: 'TEST-440-turret-voice-lines',
    by: 'doug',
    at: '2026-11-16T11:05:00Z',
    message: 'TEST-440: Turrets say sorry before they fire',
    files: { 'src/turrets.ts': turrets('Sorry') },
  },
  {
    on: 'main',
    by: 'chell',
    at: '2026-11-17T13:22:00Z',
    message: 'TEST-428: Keep the companion cube in chamber 09 after a reset',
    files: { 'src/cube.ts': "export const cubeChamber = '09';\n" },
  },
  { branch: 'TEST-412-show-saved-carts', from: 'main' },
  {
    on: 'TEST-412-show-saved-carts',
    by: 'doug',
    at: '2026-11-18T10:30:00Z',
    message: 'TEST-412: Cache saved carts for five minutes',
    files: { 'src/carts/cart-cache.ts': 'export const CART_TTL_MS = 5 * 60 * 1000;\n' },
  },
  {
    on: 'TEST-412-show-saved-carts',
    by: 'chell',
    at: '2026-11-18T11:05:00Z',
    message: 'TEST-412: Show saved carts on the account page',
    files: { 'src/account/saved-carts.ts': "export const savedCartsTitle = 'Saved carts';\n" },
  },
  {
    on: 'TEST-440-turret-voice-lines',
    by: 'doug',
    at: '2026-11-19T16:45:00Z',
    message: 'TEST-440: Give each turret its own voice',
    files: { 'src/turrets.ts': turrets('Are you still there?') },
  },
  {
    on: 'main',
    by: 'doug',
    at: '2026-11-20T08:15:00Z',
    message: 'TEST-426: Dim the lights in the observation room',
    files: { 'src/lights.ts': 'export const observationLights = 0.4;\n' },
  },
  { merge: 'TEST-412-show-saved-carts', at: '2026-11-22T09:30:00Z' },
  { branch: 'TEST-431-add-greeting-banner', from: 'main' },
  {
    on: 'TEST-431-add-greeting-banner',
    by: 'chell',
    at: '2026-11-22T14:10:00Z',
    message: 'TEST-431: Add the banner styles',
    files: { 'styles/banner.css': '.banner {\n  font-weight: 600;\n}\n' },
  },
  {
    on: 'TEST-431-add-greeting-banner',
    by: 'chell',
    at: '2026-11-22T15:02:00Z',
    message: 'TEST-431: Greet test subjects by name',
    files: {
      'src/greeting.ts':
        "export const greeting = (name: string) => `Hello, ${name}`;\n\nexport const farewell = (name: string) => (name ? `Goodbye, ${name}` : 'Goodbye');\n",
    },
  },
  { branch: 'TEST-433-fix-sign-in-copy', from: 'main' },
  {
    on: 'TEST-433-fix-sign-in-copy',
    by: 'doug',
    at: '2026-11-23T10:20:00Z',
    message: 'TEST-433: Say hi on the sign-in page',
    files: { 'src/greeting.ts': 'export const greeting = (name: string) => `Hi, ${name}`;\n' },
  },
];

// A web client of the storefront, with a file of every kind the editor opens, which `--code-files`
// adds for the Mac editor check.
const CODE_FILES: Record<string, string> = {
  'web/package.json': `${JSON.stringify(
    {
      name: 'chambers-web',
      private: true,
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build', test: 'vitest' },
      dependencies: { react: '^19.2.0', 'react-dom': '^19.2.0' },
      devDependencies: { typescript: '^5.9.0', vite: '^7.1.0', vitest: '^3.2.0' },
    },
    null,
    2,
  )}\n`,
  'web/tsconfig.json': `${JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        strict: true,
      },
      include: ['src'],
    },
    null,
    2,
  )}\n`,
  'web/README.md':
    '# Chambers web\n\nThe storefront client.\n\n- `bun run dev` serves it\n- `bun run test` checks it\n',
  'web/NOTES.md': '# Notes\n\nScratch notes for the web client.\n',
  'web/vite.config.ts':
    "import { defineConfig } from 'vite';\n\nexport default defineConfig({ server: { port: 4173 } });\n",
  'web/src/main.tsx':
    "import { createRoot } from 'react-dom/client';\n\nimport { App } from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n",
  'web/src/App.tsx':
    "import { ChamberCard } from './ChamberCard';\nimport chambers from './chambers.json';\n\nexport const App = () => (\n  <main>\n    <h1>Test Chambers</h1>\n    {chambers.map((chamber) => (\n      <ChamberCard key={chamber.id} {...chamber} />\n    ))}\n  </main>\n);\n",
  'web/src/ChamberCard.tsx':
    "type Props = { id: string; name: string; open: boolean };\n\nexport const ChamberCard = ({ id, name, open }: Props) => (\n  <article className={open ? 'open' : 'closed'}>\n    <h2>{name}</h2>\n    <p>Chamber {id}</p>\n  </article>\n);\n",
  'web/src/chambers.json': `${JSON.stringify(
    [
      { id: '01', name: 'Portal basics', open: true },
      { id: '09', name: 'Cube handling', open: true },
      { id: '19', name: 'Final test', open: false },
    ],
    null,
    2,
  )}\n`,
  'web/public/logo.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120">\n  <rect width="240" height="120" rx="16" fill="#1f6feb"/>\n  <circle cx="60" cy="60" r="36" fill="#ff9f1c"/>\n  <text x="110" y="72" font-family="Helvetica" font-size="32" fill="#ffffff">Chambers</text>\n</svg>\n',
  'web/public/turret.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160" viewBox="0 0 120 160">\n  <ellipse cx="60" cy="80" rx="40" ry="70" fill="#f2f2f2" stroke="#333" stroke-width="4"/>\n  <circle cx="60" cy="70" r="12" fill="#e5383b"/>\n</svg>\n',
};

const addOrigin = async (path: string) => {
  const origin = `${path}.git`;

  await git(join(path, '..'), 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  await git(path, 'remote', 'add', 'origin', origin);
  await git(
    path,
    'push',
    '--quiet',
    '--follow-tags',
    'origin',
    'main',
    'TEST-412-show-saved-carts',
    'TEST-440-turret-voice-lines',
    'TEST-431-add-greeting-banner~1:refs/heads/TEST-431-add-greeting-banner',
  );
  await git(path, 'fetch', '--quiet', 'origin');
  await git(path, 'remote', 'set-head', 'origin', 'main');

  for (const branch of [
    'main',
    'TEST-412-show-saved-carts',
    'TEST-440-turret-voice-lines',
    'TEST-431-add-greeting-banner',
  ]) {
    await git(path, 'branch', '--quiet', `--set-upstream-to=origin/${branch}`, branch);
  }
};

export const TURRET_FILES = {
  'README.md': '# Turret calibration\n\nAim and voice checks for the chamber turrets.\n',
};

export const createSideRepository = async (path: string, files: Files) => {
  await writeFiles(path, files);
  await git(path, 'init', '--quiet', '--initial-branch=main');
  await git(path, 'add', '.');
  await gitWith(
    path,
    signed({ by: 'chell', at: '2026-11-12T09:00:00Z' }),
    'commit',
    '--quiet',
    '--message',
    'Start the project',
  );
};

const commitHistory = async (path: string) => {
  for (const step of HISTORY) {
    if ('branch' in step) await git(path, 'branch', step.branch, step.from);
    else if ('tag' in step) {
      await gitWith(
        path,
        signed({ by: 'cave', at: step.at }),
        'tag',
        '--annotate',
        step.tag,
        '--message',
        `Release ${step.tag.slice(1)}`,
      );
    } else if ('merge' in step) {
      await git(path, 'switch', '--quiet', 'main');
      await gitWith(
        path,
        signed({ by: 'chell', at: step.at }),
        'merge',
        '--quiet',
        '--no-ff',
        '--message',
        `Merge pull request #124 from ${step.merge}`,
        step.merge,
      );
    } else await commitOn(path, step);
  }
};

export const createDemoRepository = async (
  path: string,
  {
    codeFiles = false,
    chamberNotes = 0,
    files = {},
  }: { codeFiles?: boolean; chamberNotes?: number; files?: Files } = {},
) => {
  const notes = Object.fromEntries(
    Array.from({ length: chamberNotes }, (_, index) => [
      `notes/chamber-${String(index + 1).padStart(3, '0')}.md`,
      `# Test chamber ${index + 1}\n`,
    ]),
  );

  await writeFiles(path, {
    ...FILES,
    ...(codeFiles ? CODE_FILES : {}),
    ...notes,
    ...files,
  });

  await mkdir(join(path, 'designs'), { recursive: true });
  await copyFile(CHAMBERS_MOCKUP, join(path, 'designs/chambers-mobile.png'));

  if (codeFiles) await copyFile(CHAMBERS_MOCKUP, join(path, 'web/public/mockup.png'));

  await git(path, 'init', '--quiet', '--initial-branch=main');
  await git(path, 'add', '.');
  await gitWith(
    path,
    signed({ by: 'chell', at: '2026-11-10T09:00:00Z' }),
    'commit',
    '--quiet',
    '--message',
    'Add the chamber board',
  );

  await commitHistory(path);

  await git(path, 'switch', '--quiet', 'main');
  await addOrigin(path);
};

export const demoRepositoryProvider: RepositoryProvider = async () => ({
  id: 'generic',
  generic: true,
});

const HOUR = 3_600_000;
const WORKTREE_AGES = [3 * HOUR, 26 * HOUR, 50 * HOUR, 96 * HOUR];

export const ageDemoWorktrees = async (repository: string, startedAt: number) => {
  const worktrees = await listWorktrees(repository);

  for (const [index, { path }] of worktrees.entries()) {
    const record = await worktreeRecord(path);
    const age = WORKTREE_AGES[Math.min(index, WORKTREE_AGES.length - 1)] ?? 0;
    const used = new Date(startedAt - age);

    if (record) {
      await Promise.all(['index', 'HEAD'].map((file) => utimes(join(record, file), used, used)));
    }
  }
};

type Prepared = (branch: string, workspace: string) => void;

export const demoManagedCli = (prepared?: Prepared, madeVms?: Vm[]): ManagedCli => ({
  services: async () => [{ id: 'chamber-api', kind: 'api', dependencies: [], setupFiles: [] }],
  prepare: async ({ mode, vm, clone = false, sourceRepo, root, name, branch }) => {
    const workspace = join(root, name);

    if (!existsSync(workspace)) {
      await mkdir(root, { recursive: true });

      // TEST-431's branch is already under way in the demo's history, so its worktree takes it as is.
      const made = await git(sourceRepo, 'branch', '--list', branch);

      await git(
        sourceRepo,
        'worktree',
        'add',
        ...(made ? [workspace, branch] : ['-b', branch, workspace, 'main']),
      );
    }

    if (mode === 'vm' && !vm) madeVms?.push(ownVm(workspace, clone));

    prepared?.(branch, workspace);

    return { workspace, branch, baseCommit: await git(sourceRepo, 'rev-parse', 'main') };
  },
  start: async () => ({ services: [] }),
  status: async () => ({ running: false, services: [], phone: [] }),
  phone: async () => {
    throw new Error('Phone mode is unavailable in the demo.');
  },
  stop: async () => ({ stopped: 0 }),
  remove: async () => ({ removed: true }),
});
