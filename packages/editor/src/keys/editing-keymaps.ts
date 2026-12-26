import { defaultKeymap, historyKeymap } from '@codemirror/commands';
import type { KeyBinding } from '@codemirror/view';
import { definition, keyActions } from '@visor/shared/navigation/keybindings';

// oxlint-disable-next-line visor/comments -- CodeMirror marks a key it knows as handled, so the app never sees it
const PANE_KEYS = new Set(
  keyActions()
    .map(definition)
    .filter(({ group }) => group === 'panes')
    .flatMap(({ keys }) => keys.map((key) => key.replaceAll('+', '-'))),
);

const withoutPaneKeys = (bindings: readonly KeyBinding[]) =>
  bindings.filter(({ key = '', mac = key }) => !PANE_KEYS.has(key) && !PANE_KEYS.has(mac));

export const editingKeymap = withoutPaneKeys(defaultKeymap);

export const undoKeymap = withoutPaneKeys(historyKeymap);
