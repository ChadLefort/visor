import { FrameChatSchema } from '@visor/shared/frame';
import { FrameChatAskSchema, LINK_FRAME_CHAT_PATH } from '@visor/shared/link';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { memberFrom } from './config';
import { call, type LinkState, others } from './trade';

/**
 * Chats between linked instances' wall frames: this one answering with a chat as its own frame
 * would show it, and asking another for one of its chats.
 */
export const createLinkedFrameChats = (state: LinkState) => ({
  /** A chat for a linked instance's wall frame, or none when this one's wouldn't show it. */
  frameChatFor: async (headers: Headers, input: unknown) => {
    const { frameChat } = state.options;

    if (!state.config || !frameChat || !memberFrom(state.config.group, headers)) return undefined;

    // Parsed only once the caller is known to be linked.
    const { key } = parseRequest(FrameChatAskSchema, input, 'Name a chat.');

    return { chat: await frameChat(key) };
  },
  /** A linked instance's chat for this instance's wall frame, as that one's frame shows it. */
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
