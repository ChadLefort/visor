import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { subscribeTo } from '@visor/ui/state/persisted';

import { copilotFeatures, wakeOnEdit } from '../file-editor/setup';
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

// Signed out, say: once, and only to the file being typed in.
const reportStatus = (view: EditorView, folder: string, say: (message: string) => void) => {
  let said: string | undefined;

  return subscribeTo(
    copilotStatus,
    (state) => state.folders[folder],
    (status) => {
      const problem = copilotProblem(status);

      if (problem && problem !== said && view.hasFocus) say(problem);

      said = problem;
    },
  );
};

/**
 * Copilot beside the file while it's editable and turned on, off to the side so the file never
 * waits on it. Without Copilot installed it stays plain, and asks again when the window comes back,
 * as a language server does. Returns what stops it.
 */
export const connectCopilot = (view: EditorView, { folder, path, off, say }: CopilotFile) => {
  if (off) return () => {};

  let gone = false;
  let parked = false;
  let release: (() => void) | undefined;
  let starting: Promise<void> | undefined;

  const remove = (extension: Extension = []) => {
    if (!gone) view.dispatch({ effects: copilotFeatures(extension) });
  };

  const stop = () => {
    release?.();
    release = undefined;
    parked = false;
    remove();
  };

  const wake = () => {
    if (parked) comeBack();
  };

  const start = async () => {
    const { copilotExtension, holdCopilot } = await loadClient();

    if (gone || release || !turnedOn()) return;

    let active = false;

    const held = holdCopilot(folder, () => {
      release = undefined;
      parked = active;
      active = false;
      remove(parked ? wakeOnEdit(wake) : []);
    });

    release = held.release;

    const client = await held.ready;

    if (gone || release !== held.release) return;

    if (!client) {
      stop();

      return;
    }

    active = true;
    view.dispatch({ effects: copilotFeatures(copilotExtension(client, folder, path)) });
  };

  const comeBack = () => {
    if (gone || release || !turnedOn() || document.hidden) return;

    parked = false;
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

  const stopHearing = reportStatus(view, folder, say);
  const stopComingBack = whileVisible(comeBack);

  view.dom.addEventListener('focusin', wake);

  return () => {
    gone = true;
    view.dom.removeEventListener('focusin', wake);
    stopFollowing();
    stopHearing();
    stopComingBack();
    release?.();
  };
};
