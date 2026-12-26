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

export type UnsentChat = FirstMessage & {
  agent?: AgentSettings;
  setup: NewChatSetup;
  // oxlint-disable-next-line visor/comments -- the link and prompt its page opened with, or empty
  about: string;
  // oxlint-disable-next-line visor/comments -- typed in a page that closed, for the next one to open and not one open beside it
  left?: boolean;
};

const unsent = createStore<Record<string, UnsentChat[]>>()(() => ({}));

const NO_PROJECT = 'chat';

export const keepUnsent = (project: string | undefined, chat: UnsentChat) =>
  unsent.setState((waiting) => {
    const key = project ?? NO_PROJECT;

    return { [key]: [...(waiting[key] ?? []), chat] };
  });

// oxlint-disable-next-line visor/comments -- a page opened about something takes only what was typed about it
export const takeUnsent = (
  project: string | undefined,
  about: string,
  putBack: (chat: UnsentChat) => void,
) => {
  const key = project ?? NO_PROJECT;

  const take = (opening = false) => {
    const waiting = unsent.getState()[key] ?? [];

    const chats = waiting.filter(
      (chat) => (!about || chat.about === about) && (opening || !chat.left),
    );

    if (!chats.length) return;

    unsent.setState({ [key]: waiting.filter((chat) => !chats.includes(chat)) });

    for (const chat of chats) putBack(chat);
  };

  take(true);

  return unsent.subscribe(() => take());
};

export const dropUnsent = () => unsent.setState({}, true);
