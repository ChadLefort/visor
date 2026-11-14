import { expect, it } from 'bun:test';

import { providerSettings } from '@visor/shared/code/lsp-providers';

import { createMessageAdapter } from './messages';

it('only accepts the fixed configuration for its own provider', async () => {
  const typescript = createMessageAdapter('typescript', '/repo');
  const css = createMessageAdapter('css', '/repo');
  const standard = createMessageAdapter('standard', '/repo');
  const reply = (result: unknown) => JSON.stringify({ jsonrpc: '2.0', id: 1, result });
  const listed = async () => true;
  const hints = providerSettings('typescript', [{ section: 'js/ts' }]);

  expect(await typescript(reply(hints), listed)).toBeDefined();
  expect(await css(reply([{}, null]), listed)).toBeDefined();
  expect(await standard(reply([null]), listed)).toBeDefined();
  expect(await standard(reply(hints), listed)).toBeUndefined();
  expect(await css(reply(hints), listed)).toBeUndefined();
  expect(await typescript(reply([{ inlayHints: { run: 'arbitrary' } }]), listed)).toBeUndefined();
  expect(await css(reply([{ check: { overrideCommand: ['sh'] } }]), listed)).toBeUndefined();
});
