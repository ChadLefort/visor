import { messagePicks } from '@visor/shared/browser/browser-pick';
import type { SendOutcome } from '@visor/shared/chats/transcript';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { sentMessage } from '@visor/shared/composer/sent-message';
import { messageFiles } from '@visor/shared/composer/uploads';
import { parseSkillBlock } from '@visor/shared/skills/skill-block';
import { parseVoiceMessage } from '@visor/shared/speech/speech';

export const userText = (message: string, outcome?: SendOutcome) => {
  const { text: unpicked, picks } = messagePicks(message);
  const { text: rest, files } = messageFiles(unpicked);
  const voice = parseVoiceMessage(rest);
  const skill = parseSkillBlock(rest);

  const notes = [
    ...picks.map((pick) => `From the browser: ${pick.title || pick.page}`),
    ...files.map((file) => `${file.name} · ${file.size}`),
    ...(voice ? ['Voice message'] : []),
  ];

  const written = hideCommentIds(voice?.words ?? skill?.request ?? rest);

  return { text: sentMessage(written, outcome).text, notes, skill };
};
