import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LSPClient, Transport } from '@codemirror/lsp-client';
import type { InlayHint } from '@visor/editor/testing/lsp/hint-decorations.ts';
import { hintLabel } from '@visor/editor/testing/lsp/hint-label.ts';
import { SessionClient } from '@visor/editor/testing/lsp/session-client.ts';
import { fileSymbolRows, projectSymbolRows } from '@visor/editor/testing/lsp/symbols.ts';
import type { DocumentSymbol, ProjectSymbol } from '@visor/editor/testing/lsp/symbols.ts';
import { fileEditsOf } from '@visor/editor/testing/lsp/workspace-edit.ts';
import type { WorkspaceEdit } from '@visor/editor/testing/lsp/workspace-edit.ts';

import { languageServer } from '~/server/code/lsp/servers';
import { createLspSessions } from '~/server/code/lsp/sessions';

const APP = `import { zeta, alpha } from './other';
import { hidden } from 'hidden-package';

export class Greeter {
  greet(times: number) {
    const local = times + 1;
    return local;
  }
}

export const makeGreeter = () => new Greeter();

export function total(values: number[], start = 0) {
  let sum = start;
  for (const value of values) sum += value;
  return sum;
}

console.log(alpha, zeta, hidden, total([1], 2));
`;

const TIDY = `import { alpha } from './other';\n\nconsole.log(alpha);\n`;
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

const HIDDEN_TYPES =
  'export declare function hiddenThing(): void;\nexport declare const hidden: number;\n';

const HIDDEN_PACKAGE = JSON.stringify({
  name: 'hidden-package',
  types: 'index.d.ts',
  version: '1.0.0',
});

const makeProject = async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-lsp-features-')));

  await mkdir(join(directory, 'src'));
  await mkdir(join(directory, 'node_modules/hidden-package'), { recursive: true });

  for (const [path, text] of [
    ['tsconfig.json', TSCONFIG],
    ['src/app.ts', APP],
    ['src/tidy.ts', TIDY],
    ['src/other.ts', OTHER],
    ['src/script.js', SCRIPT],
    ['node_modules/hidden-package/index.d.ts', HIDDEN_TYPES],
    ['node_modules/hidden-package/package.json', HIDDEN_PACKAGE],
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

// Through the client the editor uses, so `initialize` carries what its merge makes of them.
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
    ['src/tidy.ts', 'typescript', TIDY],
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

// Nothing to close if connecting failed, which the tests then report themselves.
afterAll(() => (server as Connection | undefined)?.close());

const fileAt = (path: string) => ({ uri: `file://${server.folder}/${path}` });

const ask = <Reply>(method: string, params: object) =>
  server.client.request<object, Reply>(method, params);

const wholeFile = { start: { line: 0, character: 0 }, end: { line: 30, character: 0 } };

test('initialize keeps working, with the client’s own capabilities intact', () => {
  expect(server.client.serverCapabilities?.documentSymbolProvider).toBe(true);
  expect(server.client.serverCapabilities?.workspaceSymbolProvider).toBe(true);
});

test('a file’s symbols are its own, with where each name is, not imports or locals', async () => {
  const found = await ask<DocumentSymbol[]>('textDocument/documentSymbol', {
    textDocument: fileAt('src/app.ts'),
  });

  const rows = fileSymbolRows(found, 'src/app.ts');

  expect(rows.map(({ text }) => text)).toEqual([
    'class Greeter',
    'method Greeter.greet',
    'variable makeGreeter',
    'function total',
  ]);

  const total = rows.at(-1);

  expect(total?.line).toBe(13);
  expect(total?.column).toBe('export function '.length + 1);
  expect(total?.lineOnly).toBe(true);
});

test('a project search leaves out nothing it finds in the directory, for the picker to judge', async () => {
  const found = await ask<ProjectSymbol[]>('workspace/symbol', { query: 'total' });
  const rows = projectSymbolRows(found, server.folder);

  expect(rows.map(({ path }) => path).toSorted()).toEqual(['src/app.ts', 'src/other.ts']);

  const total = rows.find(({ path }) => path === 'src/app.ts');

  expect(total?.text).toBe('function total');
  expect(total?.line).toBe(13);
});

test('inlay hints come once the server’s been given its settings, in both languages', async () => {
  const hints = await ask<InlayHint[] | null>('textDocument/inlayHint', {
    textDocument: fileAt('src/app.ts'),
    range: wholeFile,
  });

  const labels = (hints ?? []).map(hintLabel);

  // A name only for a literal, as LazyVim has it, so `2` gets one and `[1]` doesn't.
  expect(labels).toContain('start:');
  expect(labels).not.toContain('values:');
  expect(labels).toContain(': number');

  const script = await ask<InlayHint[] | null>('textDocument/inlayHint', {
    textDocument: fileAt('src/script.js'),
    range: wholeFile,
  });

  expect(script?.length).toBeGreaterThan(0);
});

test('organizing imports comes with its edit, and with one that changes nothing when tidy', async () => {
  const organize = (path: string) =>
    ask<{ title: string; edit?: { changes?: Record<string, { newText: string }[]> } }[]>(
      'textDocument/codeAction',
      {
        textDocument: fileAt(path),
        range: { start: wholeFile.start, end: wholeFile.start },
        context: { diagnostics: [], only: ['source.organizeImports'] },
      },
    );

  const [messy] = await organize('src/app.ts');

  expect(messy?.title).toBe('Organize Imports');
  expect(messy?.edit?.changes?.[fileAt('src/app.ts').uri]?.[0]?.newText).toContain(
    '{ alpha, zeta }',
  );

  const [tidy] = await organize('src/tidy.ts');

  expect(tidy?.edit?.changes?.[fileAt('src/tidy.ts').uri]?.[0]?.newText).toBe(
    "import { alpha } from './other';\n",
  );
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
