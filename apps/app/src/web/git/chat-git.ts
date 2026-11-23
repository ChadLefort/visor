import { persistedStore } from '@visor/ui/state/persisted';

/** Whether a chat shows its Git beside the transcript, on this device. */
export const chatGit = persistedStore<{ open: boolean }>({
  key: 'visor:git:chat',
  defaults: { open: false },
  accept: (value): value is { open: boolean } =>
    typeof (value as { open?: unknown } | null)?.open === 'boolean',
});

export const toggleChatGit = () => chatGit.setState(({ open }) => ({ open: !open }));
