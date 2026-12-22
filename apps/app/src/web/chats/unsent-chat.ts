import type { FileMention } from '@visor/shared/code/file-mentions';
import type { UploadedFile } from '@visor/shared/composer/uploads';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { createStore } from 'zustand';

import type { NewChatSetup } from './links/useNewChatLinks';

export type FirstMessage = {
  content: string;
  images: ImageAttachment[];
  files: UploadedFile[];
  fileMentions: FileMention[];
};

export type UnsentChat = FirstMessage & { agent?: AgentSettings; setup: NewChatSetup };

const unsent = createStore<Record<string, UnsentChat[]>>()(() => ({}));

const NO_PROJECT = 'chat';

export const keepUnsent = (project: string | undefined, chat: UnsentChat) =>
  unsent.setState((waiting) => {
    const key = project ?? NO_PROJECT;

    return { [key]: [...(waiting[key] ?? []), chat] };
  });

export const takeUnsent = (project: string | undefined, putBack: (chat: UnsentChat) => void) => {
  const key = project ?? NO_PROJECT;

  const take = () => {
    const chats = unsent.getState()[key] ?? [];

    if (!chats.length) return;

    unsent.setState({ [key]: [] });

    for (const chat of chats) putBack(chat);
  };

  take();

  return unsent.subscribe(take);
};
