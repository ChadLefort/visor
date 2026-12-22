import { useApp } from '@visor/cli-shared/app/context';
import { VIM_COMMAND } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { saveVim } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import { imageAttacher } from '../images/image-attacher';
import { useChatStore } from '../screen/store';

export const useBoxCommands = (draftKey: string): SlashCommand[] => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();

  const toggleVim = () => {
    const { vim, setVim } = store.getState();

    setVim(!vim);
    run(
      () => saveVim(chats, !vim),
      () => setVim(vim),
    );
  };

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
  ];
};
