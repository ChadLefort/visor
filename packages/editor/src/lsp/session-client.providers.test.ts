import { expect, test } from 'bun:test';

import { providerSettings } from '@visor/shared/code/lsp-providers';
import type { LspProvider } from '@visor/shared/code/lsp-providers';

import { providerDiagnostics } from './diagnostics';
import { fakeServer } from './lsp-server.fixture';
import { SessionClient } from './session-client';

const answerToServer = (message: object, provider: LspProvider = 'typescript') => {
  const { transport, sent, receive } = fakeServer();
  const client = new SessionClient({}, provider).connect(transport);

  sent.length = 0;
  receive(message);
  client.disconnect();

  return sent[0];
};

test('configuration adapters keep CSS objects and TypeScript hints scoped to their providers', () => {
  const items = [
    { section: 'css' },
    { section: 'scss' },
    { section: 'less' },
    { section: 'js/ts' },
    { section: 'rust-analyzer' },
  ];

  expect(providerSettings('css', items)).toEqual([{}, {}, {}, null, null]);
  expect(providerSettings('standard', items)).toEqual([null, null, null, null, null]);
  expect(providerSettings('typescript', items)[3]).toMatchObject({
    inlayHints: { parameterNames: { enabled: 'literals' } },
  });
  expect(
    answerToServer({ id: 1, method: 'workspace/configuration', params: { items } }, 'css')?.result,
  ).toEqual([{}, {}, {}, null, null]);
});

test('only the TypeScript adapter supplies a missing TypeScript diagnostic source', () => {
  const diagnostics = [
    {
      code: 2322,
      message: 'Error',
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    },
  ];

  const typescript = new SessionClient({}, 'typescript');
  const rust = new SessionClient({}, 'standard');

  expect(providerDiagnostics(typescript, diagnostics)).toMatchObject([
    { code: 2322, source: 'ts', message: 'Error' },
  ]);
  expect(providerDiagnostics(rust, diagnostics)).toEqual(diagnostics);
  typescript.disconnect();
  rust.disconnect();
});

test('the client answers what the server asks of it, and leaves replies that mention those words', () => {
  const asking = (method: string, params?: object) => answerToServer({ id: 7, method, params });

  expect(asking('client/registerCapability')).toEqual({ jsonrpc: '2.0', id: 7, result: null });

  expect(
    asking('workspace/configuration', { items: [{ section: 'js/ts' }, { section: 'editor' }] })
      ?.result,
  ).toMatchObject([{ inlayHints: { parameterNames: { enabled: 'literals' } } }, null]);

  for (const name of ['workspace/configuration', 'client/registerCapability']) {
    expect(
      answerToServer({
        method: 'textDocument/publishDiagnostics',
        params: { diagnostics: [{ message: name }] },
      }),
    ).toBeUndefined();
  }
});
