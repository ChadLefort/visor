import type { EditorView } from '@codemirror/view';
import { subscribeTo } from '@visor/ui/state/persisted';

import { copilotFeatures } from '../file-editor/setup';
import { createIdleReconnect } from '../idle-reconnect';
import { editorSettings } from '../settings/store';
import { copilotProblem, copilotStatus } from './status';

type CopilotFile = {
  folder: string;
  path: string;
  off: boolean;
  say: (message: string) => void;
};

const loadClient = () => import('./client');

const turnedOn = () => editorSettings.getState().copilot;

const reportStatus = (view: EditorView, directory: string, say: (message: string) => void) => {
  let said: string | undefined;

  return subscribeTo(
    copilotStatus,
    (state) => state.folders[directory],
    (status) => {
      const problem = copilotProblem(status);

      if (problem && problem !== said && view.hasFocus) say(problem);

      said = problem;
    },
  );
};

export const connectCopilot = (
  view: EditorView,
  { folder: directory, path, off, say }: CopilotFile,
) => {
  if (off) return () => {};

  const connection = createIdleReconnect({
    view,
    enabled: turnedOn,
    load: loadClient,
    hold: ({ holdCopilot }, onStop) => holdCopilot(directory, onStop),
    attach: ({ copilotExtension }, client) => {
      view.dispatch({ effects: copilotFeatures(copilotExtension(client, directory, path)) });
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

  const stopHearing = reportStatus(view, directory, say);

  return () => {
    stopFollowing();
    stopHearing();
    connection.dispose();
  };
};
