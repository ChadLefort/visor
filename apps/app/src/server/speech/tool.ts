import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import { voiceMessage } from '@visor/shared/speech/speech';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { textOutput } from '~/server/tools/text-output';

import { speakable, SPOKEN_LIMIT } from './speakable';
import type { Speech } from './speech';

const voiceNoteTool = (speech: Speech) =>
  defineTool({
    ...toolRegistration('voice_note'),
    description:
      "Say something out loud in Visor's voice. The clip plays in the chat, and on Discord it follows your reply as a voice message. Use it when the owner or a cron's prompt asks for audio, like a spoken joke; your written reply stays as it is.",
    parameters: obj({
      text: str({ minLength: 1, maxLength: SPOKEN_LIMIT, description: 'Exactly what to say.' }),
    }),
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, 'Voice notes', context);

      const words = speakable(args.text);

      if (!words) throw new Error('Give the voice note some words to say.');

      const clip = await speech.speakClip(words);

      return textOutput(voiceMessage(words, clip.id));
    },
  });

const VOICE =
  'When the owner or a schedule asks for something spoken, like a joke out loud, say it with voice_note, loaded with tool_search.';

export const createVoiceNoteExtension = (speech: Speech) =>
  defineExtension({
    name: 'durable.voice-note',
    sections: [
      personalSection('voice', async () => (speech.recentStatus().speaking ? VOICE : undefined)),
    ],
    tools: [voiceNoteTool(speech)],
  });
