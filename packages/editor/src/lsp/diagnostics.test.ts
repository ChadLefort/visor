import { expect, test } from 'bun:test';

import { forEachDiagnostic } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { LSPClient } from '@codemirror/lsp-client';
import { EditorState, Text } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { pushDiagnostics, pushedDiagnostics, setChannel, toDiagnostics } from './diagnostics';
import { fileEditsOf } from './workspace-edit';

const at = (line: number, character: number) => ({ line, character });

const range = { start: at(0, 0), end: at(0, 3) };

const message = (item: Parameters<typeof toDiagnostics>[1][number]) =>
  toDiagnostics(Text.of(['one']), [item])[0]?.message;

test('every problem says where it’s from', () => {
  expect(message({ range, code: 2322, source: 'ts', message: 'Nope.' })).toBe('TS2322: Nope.');
  expect(message({ range, code: 'E0308', source: 'rustc', message: 'Nope.' })).toBe(
    'rustc E0308: Nope.',
  );
  expect(message({ range, source: 'Pyright', message: 'Nope.' })).toBe('Pyright: Nope.');
  expect(message({ range, code: 'no-debugger', message: 'Nope.' })).toBe('no-debugger: Nope.');
  expect(message({ range, message: 'Nope.' })).toBe('Nope.');
});

const marks = (state: EditorState) => {
  const found: string[] = [];

  forEachDiagnostic(state, ({ message: text }, from, to) => found.push(`${text}@${from}-${to}`));

  return found.sort();
};

const mark = (from: number, to: number, text: string): Diagnostic => ({
  from,
  to,
  severity: 'error',
  message: text,
});

const apply = (state: EditorState, channel: 'pull' | 'push' | 'lint', items: Diagnostic[]) => {
  const view = {
    state,
    dispatch: (spec: TransactionSpec) => {
      view.state = view.state.update(spec).state;
    },
  };

  setChannel(view as unknown as EditorView, channel, items);

  return view.state;
};

test('each channel replaces only its own marks, and the rest stay where edits moved them', () => {
  let state = EditorState.create({ doc: 'const a = 1;\nconst b = 2;\n' });

  state = apply(state, 'pull', [mark(6, 7, 'type error')]);
  state = apply(state, 'lint', [mark(19, 20, 'no-unused')]);
  state = apply(state, 'push', [mark(0, 5, 'cargo error')]);
  expect(marks(state)).toEqual(['cargo error@0-5', 'no-unused@19-20', 'type error@6-7']);

  state = state.update({ changes: { from: 0, insert: '// new\n' } }).state;
  state = apply(state, 'pull', [mark(13, 14, 'other type error')]);

  expect(marks(state)).toEqual(['cargo error@7-12', 'no-unused@26-27', 'other type error@13-14']);

  state = apply(state, 'pull', []);
  state = apply(state, 'lint', []);
  expect(marks(state)).toEqual(['cargo error@7-12']);
});

const client = () => new LSPClient({ extensions: [pushDiagnostics] });

const publish = (to: LSPClient, params: object) =>
  pushDiagnostics.notificationHandlers['textDocument/publishDiagnostics'](to, params);

test('a report about a file nobody has open is ignored, without complaint', () => {
  const pushing = client();

  expect(
    publish(pushing, {
      uri: 'file:///repo/other.rs',
      diagnostics: [{ range, severity: 1, message: 'Nope.' }],
    }),
  ).toBe(true);

  expect(pushedDiagnostics(pushing, 'file:///repo/other.rs')).toEqual([]);
});

const FILE = 'file:///repo/src/a.rs';
const EDIT = { range, newText: 'plus' };

test('a server’s edits come either way, as a map or as a list', () => {
  const expected = [{ path: 'src/a.rs', edits: [EDIT] }];

  expect(fileEditsOf('/repo', { changes: { [FILE]: [EDIT] } })).toEqual(expected);
  expect(
    fileEditsOf('/repo', {
      documentChanges: [{ textDocument: { uri: FILE }, edits: [EDIT] }],
    }),
  ).toEqual(expected);
  expect(fileEditsOf('/repo', null)).toEqual([]);
});

test('edits to one file in several entries stay together, and the list wins over the map', () => {
  const second = { range: { start: at(1, 0), end: at(1, 1) }, newText: 'x' };

  expect(
    fileEditsOf('/repo', {
      changes: { 'file:///elsewhere/ignored.rs': [EDIT] },
      documentChanges: [
        { textDocument: { uri: FILE }, edits: [EDIT] },
        { textDocument: { uri: FILE }, edits: [second] },
      ],
    }),
  ).toEqual([{ path: 'src/a.rs', edits: [EDIT, second] }]);
});

test('an edit reaching outside the project, or making or moving files, is refused whole', () => {
  const inside = { textDocument: { uri: FILE }, edits: [EDIT] };

  expect(
    fileEditsOf('/repo', {
      documentChanges: [inside, { textDocument: { uri: 'file:///etc/hosts' }, edits: [EDIT] }],
    }),
  ).toBeUndefined();

  for (const kind of ['create', 'rename', 'delete']) {
    expect(fileEditsOf('/repo', { documentChanges: [inside, { kind }] })).toBeUndefined();
  }

  expect(fileEditsOf('/repo', { changes: { 'file:///etc/hosts': [EDIT] } })).toBeUndefined();
});
