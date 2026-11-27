import type { EditorView } from '@codemirror/view';
import { subscribeTo } from '@visor/ui/state/persisted';

import { copilotFeatures } from '../file-editor/setup';
import { createIdleReconnect } from '../idle-reconnect';
import { editorSettings } from '../settings/store';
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

  const connection = createIdleReconnect({
    view,
    enabled: turnedOn,
    load: loadClient,
    hold: ({ holdCopilot }, onStop) => holdCopilot(folder, onStop),
    attach: ({ copilotExtension }, client) => {
      view.dispatch({ effects: copilotFeatures(copilotExtension(client, folder, path)) });
    },
    clear: (_loaded, fallback) => {
      view.dispatch({ effects: copilotFeatures(fallback) });
    },
  });

  const stopFollowing = subscribeTo(
    editorSettings,
    (state) => state.copilot,
    (on) => {
      if (on) void connection.reconnect();
      else connection.stop();
    },
  );

  const stopHearing = reportStatus(view, folder, say);

  return () => {
    stopFollowing();
    stopHearing();
    connection.dispose();
  };
};
