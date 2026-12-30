import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LSPClient, Transport } from '@codemirror/lsp-client';
import type { InlayHint } from '@visor/editor/testing/lsp/hint-decorations.ts';
import { hintLabel } from '@visor/editor/testing/lsp/hint-label.ts';
import { SessionClient } from '@visor/editor/testing/lsp/session-client.ts';
import { fileEditsOf } from '@visor/editor/testing/lsp/workspace-edit.ts';
import type { WorkspaceEdit } from '@visor/editor/testing/lsp/workspace-edit.ts';

import { languageServer } from '~/server/code/lsp/servers';
import { createLspSessions } from '~/server/code/lsp/sessions';

const APP = `import { zeta, alpha } from './other';

export function total(values: number[], start = 0) {
  let sum = start;
  for (const value of values) sum += value;
  return sum;
}

console.log(alpha, zeta, total([1], 2));
`;

const OTHER = `export const alpha = 1;\nexport const zeta = 2;\nexport function totally() {}\n`;
const SCRIPT = `function add(left, right = 0) { return left + right; }\nconsole.log(add(1, 2));\n`;

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    allowJs: true,
    module: 'esnext',
    moduleResolution: 'bundler',
    target: 'es2022',
  },
  include: ['src'],
});

const makeProject = async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-lsp-features-')));

  await mkdir(join(directory, 'src'));

  for (const [path, text] of [
    ['tsconfig.json', TSCONFIG],
    ['src/app.ts', APP],
    ['src/other.ts', OTHER],
    ['src/script.js', SCRIPT],
  ] as const) {
    await writeFile(join(directory, path), text);
  }

  return directory;
};

const serverTransport = async (directory: string) => {
  const language = await languageServer('typescript', () => undefined);

  if (!language) throw new Error('TypeScript’s server is missing');

  const sessions = createLspSessions();
  let handlers: ((message: string) => void)[] = [];

  const id = sessions.open(directory, language, {
    message: (message) => {
      for (const handler of handlers) handler(message);
    },
    ended: () => {},
  });

  const send = (message: string) => void sessions.write(id, message);

  const transport: Transport = {
    send,
    subscribe: (handler) => {
      handlers.push(handler);
    },
    unsubscribe: (handler) => {
      handlers = handlers.filter((item) => item !== handler);
    },
  };

  return { transport, send, sessions };
};

type Connection = { client: LSPClient; folder: string; close: () => Promise<unknown> };

let server: Connection;

const connect = async (): Promise<Connection> => {
  const directory = await makeProject();

  try {
    return await connectIn(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });

    throw error;
  }
};

const connectIn = async (directory: string): Promise<Connection> => {
  const { transport, send, sessions } = await serverTransport(directory);

  const client = new SessionClient(
    {
      rootUri: `file://${directory}`,
      timeout: 20_000,
    },
    'typescript',
  ).connect(transport);

  await client.initializing;

  for (const [path, languageId, text] of [
    ['src/app.ts', 'typescript', APP],
    ['src/script.js', 'javascript', SCRIPT],
  ] as const) {
    const textDocument = { uri: `file://${directory}/${path}`, languageId, version: 1, text };

    send(
      JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument } }),
    );
  }

  return {
    client,
    folder: directory,
    close: async () => {
      client.disconnect();
      sessions.closeAll();
      await rm(directory, { recursive: true, force: true });
    },
  };
};

beforeAll(async () => {
  server = await connect();
});

afterAll(() => (server as Connection | undefined)?.close());

const fileAt = (path: string) => ({ uri: `file://${server.folder}/${path}` });

const ask = <Reply>(method: string, params: object) =>
  server.client.request<object, Reply>(method, params);

const wholeFile = { start: { line: 0, character: 0 }, end: { line: 30, character: 0 } };

test('inlay hints come once the server’s been given its settings, in both languages', async () => {
  const hints = await ask<InlayHint[] | null>('textDocument/inlayHint', {
    textDocument: fileAt('src/app.ts'),
    range: wholeFile,
  });

  const labels = (hints ?? []).map(hintLabel);

  expect(labels).toContain('start:');
  expect(labels).not.toContain('values:');
  expect(labels).toContain(': number');

  const script = await ask<InlayHint[] | null>('textDocument/inlayHint', {
    textDocument: fileAt('src/script.js'),
    range: wholeFile,
  });

  expect(script?.length).toBeGreaterThan(0);
});

test('advertises file moves and receives the import update from TypeScript', async () => {
  expect(server.client.serverCapabilities?.workspace?.fileOperations?.willRename).toBeDefined();

  const edits = await ask<WorkspaceEdit>('workspace/willRenameFiles', {
    files: [{ oldUri: fileAt('src/other.ts').uri, newUri: fileAt('src/renamed.ts').uri }],
  });

  expect(
    fileEditsOf(server.folder, edits)
      ?.find(({ path }) => path === 'src/app.ts')
      ?.edits.some(({ newText }) => newText.includes('renamed')),
  ).toBe(true);
});
