import { expect, test } from 'bun:test';

import { providerSettings } from '@visor/shared/code/lsp-providers';
import type { LspProvider } from '@visor/shared/code/lsp-providers';

import { providerDiagnostics } from './diagnostics';
import { SessionClient } from './session-client';

const answerToServer = (message: string, provider: LspProvider = 'typescript') => {
  const replies: string[] = [];
  let receive: ((message: string) => void) | undefined;

  const client = new SessionClient({}, provider).connect({
    send: (message) => {
      replies.push(message);
    },
    subscribe: (handler) => {
      receive = handler;
    },
    unsubscribe: () => {},
  });

  replies.length = 0;
  receive?.(message);
  client.disconnect();

  return replies[0];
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
    JSON.parse(
      answerToServer(
        JSON.stringify({ id: 1, method: 'workspace/configuration', params: { items } }),
        'css',
      ) ?? '{}',
    ).result,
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

test('a server only answers what’s asked of the client, and what it says has changed is one', () => {
  const answer = answerToServer(
    JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'workspace/diagnostic/refresh' }),
  );

  expect(JSON.parse(answer ?? '{}')).toEqual({ jsonrpc: '2.0', id: 9, result: null });
  expect(
    answerToServer(
      JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: {} }),
    ),
  ).toBeUndefined();
  expect(
    JSON.parse(
      answerToServer(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'workspace/configuration',
          params: { items: [{ section: 'rust-analyzer' }] },
        }),
      ) ?? '{}',
    ).result,
  ).toEqual([null]);
});

test('the client answers what the server asks of it, and leaves replies that mention those words', () => {
  const asking = (method: string, params?: object) =>
    JSON.parse(answerToServer(JSON.stringify({ jsonrpc: '2.0', id: 7, method, params })) ?? '{}');

  expect(asking('client/registerCapability')).toEqual({ jsonrpc: '2.0', id: 7, result: null });

  const { result } = asking('workspace/configuration', {
    items: [{ section: 'js/ts' }, { section: 'editor' }],
  });

  expect(result[0].inlayHints.parameterNames.enabled).toBe('literals');
  expect(result[1]).toBeNull();

  // What a project search or a suggestion can bring back, with those words as a symbol's name.
  for (const name of ['workspace/configuration', 'client/registerCapability'])
    expect(
      answerToServer(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: { diagnostics: [{ message: name }] },
        }),
      ),
    ).toBeUndefined();
});
