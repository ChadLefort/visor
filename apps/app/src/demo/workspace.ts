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

const git = async (cwd: string, ...args: string[]) => {
  // Bun.spawn otherwise passes the environment Bun started with, not the demo's HOME and Git setup.
  const child = Bun.spawn(['git', ...args], {
    cwd,
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  });

  // oxlint-disable-next-line react-doctor/async-defer-await -- Stdout drains before waiting on exit so a full pipe can't stall the child.
  const output = await new Response(child.stdout).text();

  if ((await child.exited) !== 0)
    throw new Error(`git ${args[0]} failed: ${await new Response(child.stderr).text()}`);

  return output.trim();
};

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
  await git(path, 'commit', '--quiet', '--message', 'Add the chamber board');
};

/** The demo's visor manages every repository with its generic provider, and no checkout's is asked. */
export const demoRepositoryProvider: RepositoryProvider = async () => ({
  id: 'personal',
  generic: true,
});

// Git worktrees without visor. The demo never starts dev servers.
export const demoManagedCli = (): ManagedCli => ({
  services: async () => [],
  prepare: async ({ sourceRepo, root, name, branch }) => {
    const workspace = join(root, name);

    if (!existsSync(workspace)) {
      await mkdir(root, { recursive: true });
      await git(sourceRepo, 'worktree', 'add', '-b', branch, workspace, 'main');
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
