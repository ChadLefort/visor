import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { KEYS_COMMAND, VIM_COMMAND } from '@visor/shared/composer/slash-commands';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';

import { saveVim } from '../backend/actions';
import { useAttachments } from '../images/useAttachments';
import { useChatStore } from '../screen/store';

export const useBoxCommands = (draftKey: string, leave: () => void): SlashCommand[] => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const { open, setLeader } = store.getState();
  const { named } = useAttachments(draftKey);

  const toggleVim = () => run(() => saveVim(chats, !store.getState().vim));

  const attach = (path: string) =>
    run(
      () => named(path),
      () => {
        const { drafts, draft } = store.getState();

        if (path && !drafts[draftKey]) draft(draftKey, `/attach ${path}`);
      },
    );

  return [
    {
      name: 'attach',
      argument: '[path]',
      description: 'Attach a file, or the image on the clipboard',
      run: attach,
    },
    { name: 'login', description: 'Sign in to a model provider', run: () => open('login') },
    { ...VIM_COMMAND, run: toggleVim },
    { name: 'theme', description: 'Change the theme', run: () => open('theme') },
    { ...KEYS_COMMAND, run: () => setLeader(true) },
    { name: 'quit', description: 'Leave Visor, and let your chats carry on', run: leave },
  ];
};
