import type { EditorView } from '@codemirror/view';
import { subscribeTo } from '@visor/ui/state/persisted';

import { copilotCompartment } from '../file-editor/setup';
import { editorSettings } from '../settings/store';
import { whileVisible } from '../while-visible';
import { copilotProblem, copilotStatus } from './status';

type CopilotFile = {
  folder: string;
  path: string;
  /** Editing off, or too big to edit: nothing to suggest. */
  off: boolean;
  /** Puts a message in the file's status line. */
  say: (message: string) => void;
};

const loadClient = () => import('./client');

const turnedOn = () => editorSettings.getState().copilot;

/**
 * Copilot beside the file while it's editable and turned on, off to the side so the file never
 * waits on it. Without Copilot installed it stays plain, and asks again when the window comes back,
 * as a language server does. Returns what stops it.
 */
export const connectCopilot = (view: EditorView, { folder, path, off, say }: CopilotFile) => {
  if (off) return () => {};

  let gone = false;
  let release: (() => void) | undefined;
  let starting: Promise<void> | undefined;
  let said: string | undefined;

  const remove = () => {
    if (!gone) view.dispatch({ effects: copilotCompartment.reconfigure([]) });
  };

  const stop = () => {
    release?.();
    release = undefined;
    remove();
  };

  const start = async () => {
    const { copilotExtension, holdCopilot } = await loadClient();

    if (gone || release || !turnedOn()) return;

    const held = holdCopilot(folder, () => {
      release = undefined;
      remove();
    });

    release = held.release;

    const client = await held.ready;

    if (gone || release !== held.release) return;

    if (!client) stop();
    else
      view.dispatch({
        effects: copilotCompartment.reconfigure(copilotExtension(client, folder, path)),
      });
  };

  const comeBack = () => {
    if (!turnedOn() || document.hidden) return;

    starting ??= start().finally(() => {
      starting = undefined;
    });
  };

  const stopFollowing = subscribeTo(
    editorSettings,
    (state) => state.copilot,
    (on) => {
      if (on) comeBack();
      else stop();
    },
  );

  // Signed out, say: once, and only to the file being typed in.
  const stopHearing = subscribeTo(
    copilotStatus,
    (state) => state.folders[folder],
    (status) => {
      const problem = copilotProblem(status);

      if (problem && problem !== said && view.hasFocus) say(problem);

      said = problem;
    },
  );

  const stopComingBack = whileVisible(comeBack);

  return () => {
    gone = true;
    stopFollowing();
    stopHearing();
    stopComingBack();
    release?.();
  };
};
