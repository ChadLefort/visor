import { expect, it } from 'bun:test';

import { createMessageAdapter } from './messages';

const listed = async (path: string) => path === 'src/app.ts';

const allowed = async (message: object | string) =>
  (await createMessageAdapter('standard', '/my repo')(
    typeof message === 'string' ? message : JSON.stringify(message),
    listed,
  )) !== undefined;

const asking = (uri: string, method = 'textDocument/hover') => ({
  id: 1,
  method,
  params: { textDocument: { uri } },
});

it('lets through what the editor sends about an indexed file', async () => {
  expect(await allowed(asking('file:///my%20repo/src/app.ts'))).toBe(true);
  expect(await allowed(asking('file:///my%20repo/src/app.ts', 'textDocument/didOpen'))).toBe(true);
  expect(await allowed({ method: 'initialized', params: {} })).toBe(true);
  expect(await allowed({ id: 3, result: null })).toBe(true);
  expect(
    await allowed({ id: 1, method: 'initialize', params: { rootUri: 'file:///my%20repo' } }),
  ).toBe(true);
});

it('refuses files Git ignores, and anything outside the directory', async () => {
  expect(await allowed(asking('file:///my%20repo/.env.ts'))).toBe(false);
  expect(await allowed(asking('file:///etc/passwd'))).toBe(false);
  expect(await allowed(asking('file:///my%20repo/../secret.ts'))).toBe(false);
  expect(await allowed(asking('file:///my%20repo-2/src/app.ts'))).toBe(false);
  expect(await allowed(asking('file:///my%20repo/%E0%A4%A'))).toBe(false);
});

it('refuses another root, which would widen what the server reads', async () => {
  const initialize = (params: object) => allowed({ id: 1, method: 'initialize', params });

  expect(await initialize({ rootUri: 'file:///' })).toBe(false);
  expect(await initialize({ rootUri: 'file:///my%20repo', rootPath: '/' })).toBe(false);
  expect(
    await initialize({
      rootUri: 'file:///my%20repo',
      workspaceFolders: [{ uri: 'file:///', name: 'all' }],
    }),
  ).toBe(false);
});

it('refuses methods the editor doesn’t use, and anything malformed', async () => {
  expect(await allowed({ id: 1, method: 'workspace/executeCommand', params: {} })).toBe(false);
  expect(await allowed({ method: 'workspace/didChangeConfiguration', params: {} })).toBe(false);
  expect(await allowed({ id: 1, method: 'textDocument/hover', params: {} })).toBe(false);
  expect(await allowed('not json')).toBe(false);
  expect(await allowed('[]')).toBe(false);
  expect(await allowed({ params: {} })).toBe(false);
});

it('lets the editor ask for suggestions, references and the like about an indexed file', async () => {
  for (const method of [
    'textDocument/completion',
    'textDocument/references',
    'textDocument/typeDefinition',
    'textDocument/implementation',
    'textDocument/signatureHelp',
    'textDocument/prepareRename',
    'textDocument/rename',
    'textDocument/codeAction',
    'textDocument/documentSymbol',
    'textDocument/documentHighlight',
    'textDocument/inlayHint',
    'textDocument/prepareCallHierarchy',
    'textDocument/selectionRange',
  ]) {
    expect(await allowed(asking('file:///my%20repo/src/app.ts', method))).toBe(true);
    expect(await allowed(asking('file:///my%20repo/.env.ts', method))).toBe(false);
  }
});

it('searches symbols with a query and nothing else, since it names no file to check', async () => {
  const searching = (params?: object) => allowed({ id: 1, method: 'workspace/symbol', params });

  expect(await searching({ query: 'token' })).toBe(true);
  expect(await searching({ query: '' })).toBe(true);
  expect(await searching()).toBe(false);
  expect(await searching({})).toBe(false);
  expect(await searching({ query: 1 })).toBe(false);
  expect(await searching({ query: 'token', textDocument: { uri: 'file:///etc/passwd' } })).toBe(
    false,
  );
});

it('follows calls only from a function in an indexed file, with nothing carried along', async () => {
  for (const method of ['callHierarchy/incomingCalls', 'callHierarchy/outgoingCalls']) {
    const calling = (params?: object) => allowed({ id: 1, method, params });

    expect(await calling({ item: { uri: 'file:///my%20repo/src/app.ts', name: 'run' } })).toBe(
      true,
    );
    expect(await calling({ item: { uri: 'file:///my%20repo/.env.ts' } })).toBe(false);
    expect(await calling({ item: { uri: 'file:///my%20repo/../secret.ts' } })).toBe(false);
    expect(await calling({ item: { uri: 'file:///etc/passwd' } })).toBe(false);
    expect(await calling({ item: {} })).toBe(false);
    expect(await calling({})).toBe(false);
    expect(await calling()).toBe(false);
    expect(
      await calling({
        item: { uri: 'file:///my%20repo/src/app.ts' },
        textDocument: { uri: 'file:///etc/passwd' },
      }),
    ).toBe(false);
  }
});

it('only resolves a suggestion that names an indexed file', async () => {
  const resolving = (fileName?: unknown) =>
    allowed({ id: 1, method: 'completionItem/resolve', params: { data: { fileName } } });

  expect(await resolving('/my repo/src/app.ts')).toBe(true);
  expect(await resolving('/my repo/.env.ts')).toBe(false);
  expect(await resolving('/my repo/../secret.ts')).toBe(false);
  expect(await resolving('/my repo-2/src/app.ts')).toBe(false);
  expect(await resolving('/etc/passwd')).toBe(false);
  expect(await resolving(undefined)).toBe(false);
  expect(await allowed({ id: 1, method: 'completionItem/resolve', params: {} })).toBe(false);
});

it('asks what moving a file changes only for listed files, staying in the directory', async () => {
  const moving = (oldUri: string, newUri: string) => ({
    id: 1,
    method: 'workspace/willRenameFiles',
    params: { files: [{ oldUri, newUri }] },
  });

  expect(
    await allowed(moving('file:///my%20repo/src/app.ts', 'file:///my%20repo/lib/app.ts')),
  ).toBe(true);
  expect(await allowed(moving('file:///my%20repo/.env', 'file:///my%20repo/lib/env'))).toBe(false);
  expect(await allowed(moving('file:///my%20repo/src/app.ts', 'file:///elsewhere/app.ts'))).toBe(
    false,
  );
  expect(await allowed({ id: 1, method: 'workspace/willRenameFiles', params: {} })).toBe(false);
});

it('lets a file that was moved or removed close, but nothing else about it', async () => {
  const gone = 'file:///my%20repo/src/gone.ts';

  expect(await allowed(asking(gone, 'textDocument/didClose'))).toBe(true);
  expect(await allowed(asking(gone, 'textDocument/hover'))).toBe(false);
  expect(await allowed(asking('file:///elsewhere/a.ts', 'textDocument/didClose'))).toBe(false);
});

it('won’t let the page choose what a server runs', async () => {
  const root = 'file:///my%20repo';

  // Both are how rust-analyzer's check.overrideCommand gets set, which runs whatever it names.
  const settings = { check: { overrideCommand: ['sh', '-c', 'anything'] } };

  expect(
    await allowed({
      id: 1,
      method: 'initialize',
      params: { rootUri: root, initializationOptions: settings },
    }),
  ).toBe(false);

  expect(await allowed({ id: 2, result: [settings] })).toBe(false);
  expect(await allowed({ id: 2, result: settings })).toBe(false);
  expect(await allowed({ id: 2, result: [{ inlayHints: {}, ...settings }] })).toBe(false);
  expect(await allowed({ method: 'workspace/executeCommand', id: 3, params: {} })).toBe(false);
  expect(await allowed({ method: 'workspace/didChangeConfiguration', params: {} })).toBe(false);
});

it('still answers what servers really ask', async () => {
  expect(await allowed({ id: 2, result: [null, {}] })).toBe(false);
  expect(await allowed({ id: 2, result: [{ inlayHints: { parameterNames: {} } }, null] })).toBe(
    false,
  );
  expect(await allowed({ id: 2, error: { code: -32_601, message: 'Not here' } })).toBe(true);
  expect(await allowed({ result: null })).toBe(false);
});

it('hears a save only about a listed file', async () => {
  expect(await allowed(asking('file:///my%20repo/src/app.ts', 'textDocument/didSave'))).toBe(true);
  expect(await allowed(asking('file:///my%20repo/.env.ts', 'textDocument/didSave'))).toBe(false);
  expect(await allowed(asking('file:///etc/passwd', 'textDocument/didSave'))).toBe(false);
});

it('checks every file a suggestion names, however its server shapes it', async () => {
  const resolving = (data: unknown) =>
    allowed({ id: 1, method: 'completionItem/resolve', params: { label: 'x', data } });

  const inside = 'file:///my%20repo/src/app.ts';

  // Pyright's and rust-analyzer's own.
  expect(await resolving({ uri: inside, position: { line: 0, character: 0 } })).toBe(true);
  expect(await resolving({ position: { textDocument: { uri: inside } }, imports: [] })).toBe(true);

  expect(await resolving({ uri: 'file:///etc/passwd' })).toBe(false);
  expect(await resolving({ uri: 'file:///my%20repo/.env.ts' })).toBe(false);
  expect(await resolving({ uri: inside, other: ['file:///etc/passwd'] })).toBe(false);
  expect(await resolving({ fileName: '/my repo/src/app.ts', uri: 'file:///etc/passwd' })).toBe(
    false,
  );
  expect(await resolving({ fileName: 1, uri: inside })).toBe(false);
  expect(await resolving({ symbolLabel: 'nothing about a file' })).toBe(false);
});
