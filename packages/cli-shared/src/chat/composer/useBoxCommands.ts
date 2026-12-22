import { useApp } from '@visor/cli-shared/app/context';
import { KEYS_COMMAND, VIM_COMMAND } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { saveVim } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import { imageAttacher } from '../images/image-attacher';
import { useChatStore } from '../screen/store';

export const useBoxCommands = (draftKey: string, leave: () => void): SlashCommand[] => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const { open, setLeader } = store.getState();

  const toggleVim = () => run(() => saveVim(chats, !store.getState().vim));

  const attach = (path: string) =>
    run(
      () => imageAttacher(store, draftKey).named(path),
      () => {
        if (path) store.getState().draft(draftKey, `/image ${path}`);
      },
    );

  return [
    {
      name: 'image',
      argument: '[path]',
      description: 'Attach an image file, or the image on the clipboard',
      run: attach,
    },
    { ...VIM_COMMAND, run: toggleVim },
    { name: 'theme', description: 'Change the theme', run: () => open('theme') },
    { ...KEYS_COMMAND, run: () => setLeader(true) },
    { name: 'quit', description: 'Leave Visor, and let your chats carry on', run: leave },
  ];
};
