import { Prec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { runShortcut, shortcutFor } from '@visor/ui/commands/registry';

// oxlint-disable-next-line visor/comments -- CodeMirror and Vim mark a key they know as handled, so the app never sees it
export const paneKeys = Prec.highest(
  EditorView.domEventHandlers({
    keydown: (event) => {
      if (!shortcutFor(event)?.keys?.startsWith('panes.')) return false;

      runShortcut(event);

      return true;
    },
  }),
);
