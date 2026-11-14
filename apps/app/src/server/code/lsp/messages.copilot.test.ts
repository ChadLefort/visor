import { expect, it } from 'bun:test';

import { createMessageAdapter } from './messages';

const listed = async (path: string) => path === 'src/app.ts';
const FILE = 'file:///my%20repo/src/app.ts';
const IGNORED = 'file:///my%20repo/.env.ts';

const passed = (message: object) =>
  createMessageAdapter('copilot', '/my repo')(JSON.stringify(message), listed);

const command = { command: 'github.copilot.didAcceptCompletionItem', arguments: ['a1b2'] };

it('starts Copilot as Visor, in the session’s folder, whatever the page sends', async () => {
  const sent = await passed({
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: { rootUri: 'file:///my%20repo', capabilities: { workspace: { configuration: true } } },
  });

  const { params } = JSON.parse(sent ?? '{}') as {
    params: {
      initializationOptions: { editorInfo: { name: string; version: string } };
      workspaceFolders: unknown;
      capabilities: unknown;
    };
  };

  expect(params.initializationOptions.editorInfo.name).toBe('Visor');
  expect(params.initializationOptions.editorInfo.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(params.workspaceFolders).toEqual([{ uri: 'file:///my%20repo', name: 'my repo' }]);
  expect(params.capabilities).toEqual({
    workspace: { configuration: true, workspaceFolders: true },
  });

  for (const own of [
    { rootUri: 'file:///my%20repo', initializationOptions: { githubAppId: 'other' } },
    { rootUri: 'file:///my%20repo', workspaceFolders: [{ uri: 'file:///', name: 'all' }] },
    { rootUri: 'file:///' },
  ])
    expect(await passed({ id: 0, method: 'initialize', params: own })).toBeUndefined();
});

it('asks for suggestions and says what’s in focus only about indexed files', async () => {
  for (const method of ['textDocument/inlineCompletion', 'textDocument/didFocus']) {
    const asking = { id: 1, method, params: { textDocument: { uri: FILE, version: 2 } } };

    expect(await passed(asking)).toBe(JSON.stringify(asking));
    expect(
      await passed({ ...asking, params: { textDocument: { uri: IGNORED, version: 2 } } }),
    ).toBeUndefined();

    // Nobody else's session takes them.
    expect(
      await createMessageAdapter('standard', '/my repo')(JSON.stringify(asking), listed),
    ).toBeUndefined();
  }

  expect(
    await passed({ id: 1, method: 'textDocument/hover', params: { textDocument: { uri: FILE } } }),
  ).toBeDefined();
});

it('reports a suggestion shown or taken by its id, and runs no other command', async () => {
  expect(
    await passed({ method: 'textDocument/didShowCompletion', params: { item: { command } } }),
  ).toBeDefined();
  expect(
    await passed({
      method: 'textDocument/didPartiallyAcceptCompletion',
      params: { item: { command }, acceptedLength: 4 },
    }),
  ).toBeDefined();
  expect(
    await passed({ id: 2, method: 'workspace/executeCommand', params: command }),
  ).toBeDefined();

  for (const [method, params] of [
    ['workspace/executeCommand', { ...command, command: 'github.copilot.signOut' }],
    ['workspace/executeCommand', { ...command, arguments: [{ uri: IGNORED }] }],
    ['workspace/executeCommand', { ...command, arguments: ['a', 'b'] }],
    ['textDocument/didShowCompletion', { item: { command, insertText: 'x', uri: IGNORED } }],
    ['textDocument/didPartiallyAcceptCompletion', { item: { command }, acceptedLength: 0 }],
    ['workspace/didChangeConfiguration', { settings: { http: { proxy: 'http://elsewhere' } } }],
    ['signIn', {}],
  ] as const)
    expect(await passed({ id: 3, method, params })).toBeUndefined();

  expect(await createMessageAdapter('copilot', '/my repo')('not json', listed)).toBeUndefined();
});
