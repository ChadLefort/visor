import { LSPPlugin } from '@codemirror/lsp-client';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { Command } from '@visor/ui/commands/registry';
import { ChevronsLeftRight, ChevronsRightLeft } from 'lucide-react';

import { requestResult } from '../lsp/session-client';
import { EXPAND_SELECTION, SHRINK_SELECTION } from '../tab-commands';
import { leaveVisual, selectingLines } from '../vim/file-editor-vim';
import {
  largerSpan,
  type ServerRange,
  serverSpans,
  smallerSpan,
  type Span,
  syntaxSpans,
} from './selection-steps';
import type { FileSession } from './session';

/** The stretches around where the cursor started, and where to put it back. */
type Steps = { doc: Text; origin: number; spans: Span[] };

const kept = new WeakMap<EditorView, Steps>();

// The syntax tree answers at once, so this doesn't wait long for what's only a little better.
const SERVER_MS = 1500;

// Selecting isn't worth most of a gigabyte, so with editing off it uses a server that's already up
// rather than starting one, and otherwise the syntax tree.
const askServer = async (view: EditorView, at: number) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return undefined;

  plugin.client.sync();

  const result = await requestResult<unknown, ServerRange[] | null>(
    plugin.client,
    'textDocument/selectionRange',
    {
      textDocument: { uri: plugin.uri },
      positions: [plugin.toPosition(at)],
    },
    { timeout: SERVER_MS },
  );

  if (!result.ok) return undefined;

  const found = result.value;

  return found?.[0] && serverSpans(view.state.doc, found[0]);
};

// Still the same walk if nothing else has moved the selection since the last step.
const walkingFrom = (view: EditorView) => {
  const { doc, selection } = view.state;
  const steps = kept.get(view);
  const { from, to, empty, head } = selection.main;

  if (steps?.doc !== doc) return undefined;

  const onStep = steps.spans.some((span) => span.from === from && span.to === to);

  return onStep || (empty && head === steps.origin) ? steps : undefined;
};

const select = (view: EditorView, anchor: number, head: number) => {
  // A whole-line selection would stretch whatever it's given to whole lines.
  if (selectingLines(view)) leaveVisual(view);

  view.dispatch({ selection: { anchor, head }, scrollIntoView: true, userEvent: 'select' });
};

const stepSelection = async ({ view }: FileSession, direction: 'out' | 'in') => {
  if (!view) return;

  const { doc, selection } = view.state;
  const { main } = selection;

  const steps = walkingFrom(view) ?? {
    doc,
    origin: main.from,
    spans: (await askServer(view, main.from)) ?? syntaxSpans(view.state, main),
  };

  // A reply can arrive after the file changed, the cursor moved or the view went away.
  if (!view.dom.isConnected || view.state.doc !== doc || !view.state.selection.eq(selection))
    return;

  kept.set(view, steps);

  if (direction === 'out') {
    const next = largerSpan(steps.spans, main);

    if (next) select(view, next.from, next.to);

    return;
  }

  const next = smallerSpan(steps.spans, main);

  if (next) select(view, next.from, next.to);
  else if (!main.empty) select(view, steps.origin, steps.origin);
};

/** LazyVim's incremental selection, from a key or the palette. */
export const selectionCommands = (session: FileSession): Command[] => [
  {
    id: EXPAND_SELECTION,
    label: 'Expand selection',
    icon: ChevronsLeftRight,
    run: () => void stepSelection(session, 'out'),
  },
  {
    id: SHRINK_SELECTION,
    label: 'Shrink selection',
    icon: ChevronsRightLeft,
    run: () => void stepSelection(session, 'in'),
  },
];
