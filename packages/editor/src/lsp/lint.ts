import { ViewPlugin } from '@codemirror/view';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import { lintCodeText } from '../queries';
import { setChannel, toDiagnostics } from './diagnostics';

const LINT_DELAY_MS = 500;

/**
 * The project's lint results for what's in the editor, after a pause in typing, one at a time. It
 * lives with the language server, so it's gone when that stops, and it never runs with editing off
 * even when the server's up, since a project's lint config can be code.
 */
export const lspLint = (directory: string, path: string) =>
  ViewPlugin.fromClass(
    class {
      lintLater = new Debouncer(() => void this.lint(), { wait: LINT_DELAY_MS });
      running = false;
      again = false;
      destroyed = false;

      constructor(readonly view: EditorView) {
        this.lintLater.maybeExecute();
      }

      update({ docChanged, state, startState }: ViewUpdate) {
        if (docChanged || state.readOnly !== startState.readOnly) this.lintLater.maybeExecute();
      }

      async lint() {
        if (this.view.state.readOnly) return;

        if (this.running) {
          this.again = true;

          return;
        }

        this.running = true;

        const { doc } = this.view.state;
        // A lint that fails leaves the last results up; the next edit asks again.
        const problems = await lintCodeText(directory, path, doc.toString()).catch(() => null);

        this.running = false;

        if (this.destroyed) return;

        if (this.again) {
          this.again = false;
          this.lintLater.maybeExecute();
        } else if (problems && this.view.state.doc === doc) {
          setChannel(this.view, 'lint', toDiagnostics(doc, problems));
        }
      }

      destroy() {
        this.destroyed = true;
        this.lintLater.cancel();
      }
    },
  );
