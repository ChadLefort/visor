import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { RepositoryProvider } from '@/server/repositories/repositories';
import type { Application } from '@/server/runtime/application';
import type { ManagedCli } from '@/server/workspaces/managed-cli';

/** A phone mockup of the chamber board, for Visor's read tool and for an owner message. */
export const CHAMBERS_MOCKUP = join(import.meta.dir, 'assets/chambers-mobile.png');

/** The owner shares design's mockup in TEST-436's conversation, as the demo does once Research ends. */
export const shareChamberMockup = async (conversations: Application['conversations']) =>
  conversations.message(
    'TEST-436',
    'Rick sent this phone mockup. Can you match it?',
    'followUp',
    'demo-owner-mockup',
    [{ mimeType: 'image/png', data: (await Bun.file(CHAMBERS_MOCKUP).bytes()).toBase64() }],
  );

const gitWith = async (cwd: string, env: Record<string, string>, ...args: string[]) => {
  // Bun.spawn otherwise passes the environment Bun started with, not the demo's HOME and Git setup.
  const child = Bun.spawn(['git', ...args], {
    cwd,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  // oxlint-disable-next-line react-doctor/async-defer-await -- Stdout drains before waiting on exit so a full pipe can't stall the child.
  const output = await new Response(child.stdout).text();

  if ((await child.exited) !== 0)
    throw new Error(`git ${args[0]} failed: ${await new Response(child.stderr).text()}`);

  return output.trim();
};

const git = (cwd: string, ...args: string[]) => gitWith(cwd, {}, ...args);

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
      <p class="lede">19 chambers · 6 in test · 1 cake missing</p>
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
          <p>Decommissioned, pending the cake inquiry</p>
        </article>
      </section>
    </main>
    <footer class="site-footer">© 2025 Aperture Laboratories</footer>
  </body>
</html>
`,
  'styles/site.css': `:root {
  --gap: 24px;
  --card: #ffffff;
  --ink: #1c2230;
  --brand: #2f6fde;
  --alert: #d1242f;
}

body {
  margin: 0;
  color: var(--ink);
  font: 16px/1.5 system-ui, sans-serif;
}

.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 24px;
  border-bottom: 1px solid #d9dee8;
}

.site-header a {
  color: var(--brand);
  text-decoration: none;
}

.site-header .logo {
  color: var(--ink);
  font-weight: 700;
}

.site-header nav {
  display: flex;
  gap: 16px;
}

main {
  max-width: 1480px;
  margin: 0 auto;
  padding: 48px 24px;
}

h1 {
  margin: 0;
}

.lede {
  color: #5b6475;
}

.chamber-grid {
  display: flex;
  gap: var(--gap);
}

.chamber {
  width: 340px;
  padding: 24px;
  border: 1px solid #d9dee8;
  border-radius: 12px;
  background: var(--card);
}

.chamber h2 {
  margin: 0 0 4px;
}

.chamber p {
  margin: 0;
}

.state {
  font-weight: 600;
}

.chamber-testing {
  border-color: var(--brand);
}

.chamber-missing {
  border-color: var(--alert);
  color: var(--alert);
}

@media (max-width: 960px) {
  main {
    padding: 32px 16px;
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

// Fixed authors and dates, so the Git panel's history reads the same in every demo.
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

const commitOn = async (path: string, change: Change) => {
  await git(path, 'switch', '--quiet', change.on);

  for (const [file, content] of Object.entries(change.files)) {
    await mkdir(join(path, file, '..'), { recursive: true });
    await writeFile(join(path, file), content);
  }

  await git(path, 'add', '.');
  await gitWith(path, signed(change), 'commit', '--quiet', '--message', change.message);
};

const turrets = (line: string) => `export const turretLine = () => '${line}';\n`;

// main with a release tag, TEST-412 merged into it, TEST-440 still open, and TEST-431's branch
// two commits on, one of them pushed: lanes, a merge, tags and remote branches to draw.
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
];

// A bare repository beside the checkout stands in for GitHub, so branches have upstreams.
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
  ])
    await git(path, 'branch', '--quiet', `--set-upstream-to=origin/${branch}`, branch);
};

// A real git repository, so worktrees, diffs and inline review behave like a real ticket.
export const createDemoRepository = async (path: string) => {
  for (const [file, content] of Object.entries(FILES)) {
    await mkdir(join(path, file, '..'), { recursive: true });
    await writeFile(join(path, file), content);
  }

  await mkdir(join(path, 'designs'), { recursive: true });
  await copyFile(CHAMBERS_MOCKUP, join(path, 'designs/chambers-mobile.png'));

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

  for (const step of HISTORY) {
    if ('branch' in step) await git(path, 'branch', step.branch, step.from);
    else if ('tag' in step)
      await gitWith(
        path,
        signed({ by: 'cave', at: step.at }),
        'tag',
        '--annotate',
        step.tag,
        '--message',
        `Release ${step.tag.slice(1)}`,
      );
    else if ('merge' in step) {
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

  await git(path, 'switch', '--quiet', 'main');
  await addOrigin(path);
};

/** The demo's visor manages every repository with its generic provider, and no checkout's is asked. */
export const demoRepositoryProvider: RepositoryProvider = async () => ({
  id: 'generic',
  generic: true,
});

// Git worktrees without visor. The demo never starts dev servers.
export const demoManagedCli = (): ManagedCli => ({
  // The demo's dev servers' API, which the phone's site list leaves out.
  services: async () => [{ id: 'chamber-api', kind: 'api', dependencies: [], setupFiles: [] }],
  prepare: async ({ sourceRepo, root, name, branch }) => {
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
