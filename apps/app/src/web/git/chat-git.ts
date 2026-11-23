import { persistedStore } from '@visor/ui/state/persisted';
import { createStore } from 'zustand';

/** Whether a chat shows its Git beside the transcript, on this device. */
export const chatGit = persistedStore<{ open: boolean }>({
  key: 'visor:git:chat',
  defaults: { open: false },
  accept: (value): value is { open: boolean } =>
    typeof (value as { open?: unknown } | null)?.open === 'boolean',
});

/**
 * Whether Git was asked for since the page loaded. Without room for the column, only that opens Git
 * as a window, so one left open on a wider screen doesn't pop up by itself.
 */
export const chatGitAsked = createStore(() => ({ asked: false }));

export const toggleChatGit = () => {
  const open = !chatGit.getState().open;

  chatGit.setState({ open });
  chatGitAsked.setState({ asked: open });
};
