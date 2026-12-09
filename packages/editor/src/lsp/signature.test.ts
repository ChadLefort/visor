/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { EditorState } from '@codemirror/state';
import type { StateEffect, TransactionSpec } from '@codemirror/state';
import type { EditorView, Tooltip } from '@codemirror/view';

import { askSignature } from './signature';

const LABEL = 'add(first: number, second: number): number';

type Parameter = { label: string | [number, number] };

const shown = async (parameters: Parameter[] | undefined, activeParameter = 0) => {
  const dispatched: TransactionSpec[] = [];

  const client = {
    sync: () => {},
    request: async () => ({ signatures: [{ label: LABEL, parameters }], activeParameter }),
  };

  const view = {
    state: EditorState.create({ doc: 'add(1, 2)', selection: { anchor: 7 } }),
    dom: { isConnected: true },
    dispatch: (spec: TransactionSpec) => dispatched.push(spec),
    plugin: () => ({
      client,
      uri: 'file:///repo/a.ts',
      toPosition: (character: number) => ({ line: 0, character }),
    }),
  };

  await askSignature(view as unknown as EditorView);

  const tip = (dispatched[0]?.effects as StateEffect<Tooltip>).value;
  const { dom } = tip.create(view as unknown as EditorView);

  return {
    text: dom.textContent,
    active: dom.querySelector('.cm-lsp-active-parameter')?.textContent,
  };
};

test('the active parameter is found by its text or by its offsets', async () => {
  expect(await shown([{ label: 'first: number' }, { label: 'second: number' }], 1)).toEqual({
    text: LABEL,
    active: 'second: number',
  });
  expect((await shown([{ label: [4, 17] }])).active).toBe('first: number');
});

test('a parameter the label doesn’t hold leaves the signature plain', async () => {
  expect(await shown([{ label: 'gone' }])).toEqual({ text: LABEL, active: undefined });
  expect(await shown(undefined)).toEqual({ text: LABEL, active: undefined });
});
