import { FrameChatSchema } from '@visor/shared/frame/frame';
import { FrameChatAskSchema, LINK_FRAME_CHAT_PATH } from '@visor/shared/link/link';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { call, others } from './trade';
import type { LinkState } from './trade';

export const createLinkedFrameChats = (state: LinkState) => ({
  frameChatFor: async (input: unknown) => {
    const { frameChat } = state.options;

    if (!frameChat) return undefined;

    const { key } = parseRequest(FrameChatAskSchema, input, 'Name a chat.');

    return { chat: await frameChat(key) };
  },
  frameChatOn: async (url: string, key: string) => {
    const member =
      state.config &&
      others(state.config.group, state.config.self).find((instance) => instance.url === url);

    if (!member) return undefined;

    // The other instance refusing it is no chat to show; not answering is a failure the frame tries
    // again, rather than a chat that's gone.
    const answer = await call(state, member.url, LINK_FRAME_CHAT_PATH, { key }).catch(
      (error: unknown) => {
        if (error instanceof RequestError && error.code === 'invalid-request') return undefined;

        throw error;
      },
    );

    const chat = FrameChatSchema.safeParse(answer);

    return chat.success ? chat.data : undefined;
  },
});
