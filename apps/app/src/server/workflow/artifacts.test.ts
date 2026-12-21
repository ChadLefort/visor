import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { ONE_DARK } from '@visor/shared/appearance/themes';
import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';

import { createConfinement } from '~/server/files/confinement';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { artifactResponse, createArtifactTool } from './artifacts';
import { ArtifactVersionDoc, BoardDoc } from './documents';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-artifacts-'));
  const { options, faux } = createFixtureModels();
  let step = 0;

  const page = (heading: string, padding = '') =>
    `<!doctype html><html><body><h1>${heading}</h1><img src="shot.png"><script>document.title = 'x'${padding}</script></body></html>`;

  await mkdir(join(root, 'report'));
  await writeFile(join(root, 'report', 'index.html'), page('First'));
  await writeFile(join(root, 'report', 'shot.png'), 'png bytes');

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript: TranscriptContext) => {
      step += 1;

      if (transcript.messages.at(-1)?.role === 'toolResult' && step > 3) {
        return fauxAssistantMessage('Done.');
      }

      const call = [
        fauxToolCall('create_artifact', {
          title: 'Research report',
          kind: 'html',
          path: join(root, 'report', 'index.html'),
        }),
        fauxToolCall('create_artifact', {
          id: 'research-report',
          title: 'Research report',
          kind: 'html',
          content: page('Second', `\n// ${'x'.repeat(3 * 1024 * 1024)}`),
        }),
        fauxToolCall('stage', {
          action: 'finish',
          stage: 'research',
          outcome: 'completed',
          summary: 'Done.',
        }),
      ][step - 1];

      return call
        ? fauxAssistantMessage(call, { stopReason: 'toolUse' })
        : fauxAssistantMessage('Done.');
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
    instances: [{ name: 'Tower', url: 'https://visor-tower.example.com' }],
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await app.jira.createTicket({
    key: 'PROJ-9',
    summary: 'Ticket PROJ-9',
    description: 'Look into it.',
  });

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    'PROJ-9'
  ];

  await (id && (await app.harness.conversation(id, BACKGROUND_CONTEXT)))?.waitForIdle(
    BACKGROUND_CONTEXT,
  );

  return app;
};

test('an agent publishes and revises an artifact the owner opens as a sandboxed page', async () => {
  const app = await openApp();
  const snapshot = await app.conversations.snapshot('PROJ-9');

  expect(snapshot.artifacts).toMatchObject([
    { id: 'research-report', title: 'Research report', kind: 'html', versions: [2, 1] },
  ]);
  expect(snapshot.artifacts?.[0]?.bytes).toBeGreaterThan(3 * 1024 * 1024);

  const latest = await app.conversations.artifact('PROJ-9', 'research-report');

  expect(await latest?.text()).toContain('<h1>Second</h1>');
  expect(latest?.headers.get('content-type')).toBe('text/html; charset=utf-8');

  const policy = latest?.headers.get('content-security-policy') ?? '';

  expect(policy).toContain('sandbox allow-scripts');
  expect(policy).not.toContain('allow-same-origin');
  expect(policy).toContain('connect-src https: wss: data: blob:;');
  expect(policy).toContain("script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https:");
  expect(policy).not.toContain('http:');
  expect(policy).toContain("frame-ancestors 'self' https://visor-tower.example.com;");

  const first = await (await app.conversations.artifact('PROJ-9', 'research-report', 1))?.text();

  expect(first).toContain('<h1>First</h1>');
  expect(first).toContain(`<img src="data:image/png;base64,${btoa('png bytes')}">`);
  expect(await app.conversations.artifact('PROJ-9', 'research-report', 7)).toBeUndefined();
  expect(await app.conversations.artifact('PROJ-9', 'missing')).toBeUndefined();
});

test("a diagram loads Visor's own copy of Mermaid, never a CDN's, on an opaque origin", async () => {
  const page = artifactResponse({ kind: 'mermaid', title: 'Flow', content: 'graph TD; A-->B' }, []);

  const html = await page.text();
  const policy = page.headers.get('content-security-policy') ?? '';

  expect(html).toContain(`<script src="${MERMAID_SCRIPT_PATH}"></script>`);
  expect(html).not.toContain('jsdelivr');
  expect(html).toContain('<pre class="mermaid">graph TD; A--&gt;B</pre>');
  // oxlint-disable-next-line visor/comments -- browser behavior, checked in WebKit and Chromium
  // `'self'` names Visor's address, which WebKit and Chromium both match from the sandboxed page.
  expect(policy).toContain("script-src 'self' ");
  expect(policy).toContain('sandbox allow-scripts');
  expect(policy).not.toContain('allow-same-origin');
});

test('a diagram Mermaid cannot draw still reads: its source in the theme text, and why', async () => {
  const html = await artifactResponse(
    { kind: 'mermaid', title: 'Flow', content: 'graph TD; A--' },
    [],
  ).text();

  expect(html).toContain(`color:${ONE_DARK.text}`);
  expect(html).toContain("Mermaid didn't load.");
  expect(html).toContain("Visor couldn't draw this diagram: ");
});

test('a conversation keeps any number of artifacts and every version of each', async () => {
  const app = await openApp();

  const owner = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    'PROJ-9'
  ];

  if (!owner) throw new Error('The ticket is missing.');

  const tool = createArtifactTool(createConfinement('/memory'));

  const api = {
    conversationId: owner,
    commit: app.harness.commit.bind(app.harness),
    snapshot: app.harness.snapshot.bind(app.harness),
  } as unknown as ToolExecutionApi;

  const publish = (id: string, content: string) =>
    tool.execute({ id, title: id, kind: 'markdown', content } as never, api, BACKGROUND_CONTEXT);

  for (let index = 0; index < 35; index++) await publish(`page-${index}`, `# Page ${index}`);

  for (let version = 2; version <= 8; version++) await publish('page-0', `# Version ${version}`);

  const { artifacts = [] } = await app.conversations.snapshot('PROJ-9');

  expect(artifacts).toHaveLength(36);
  expect(artifacts.find((item) => item.id === 'page-0')?.versions).toEqual([
    8, 7, 6, 5, 4, 3, 2, 1,
  ]);
  expect(await (await app.conversations.artifact('PROJ-9', 'page-0', 1))?.text()).toBe('# Page 0');
});

test('deleting an artifact deletes every version', async () => {
  const app = await openApp();

  const ticket = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    'PROJ-9'
  ];

  if (!ticket) throw new Error('The ticket is missing.');

  expect(
    await app.harness.snapshot(ArtifactVersionDoc, ticket, 'research-report@2', BACKGROUND_CONTEXT),
  ).toBeDefined();

  expect(await app.conversations.deleteArtifact('PROJ-9', 'missing')).toBe(false);
  expect(await app.conversations.deleteArtifact('PROJ-9', 'research-report')).toBe(true);
  expect((await app.conversations.snapshot('PROJ-9')).artifacts).toEqual([]);
  expect(await app.conversations.artifact('PROJ-9', 'research-report', 1)).toBeUndefined();
  expect(
    await app.harness.snapshot(ArtifactVersionDoc, ticket, 'research-report@2', BACKGROUND_CONTEXT),
  ).toBeUndefined();
});
