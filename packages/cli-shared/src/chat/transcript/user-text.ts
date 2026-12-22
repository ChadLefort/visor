import { messagePicks } from '@visor/shared/browser/browser-pick';
import type { SendOutcome } from '@visor/shared/chats/transcript';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { sentMessage } from '@visor/shared/composer/sent-message';
import { messageFiles } from '@visor/shared/composer/uploads';
import { parseSkillBlock, skillCommand } from '@visor/shared/skills/skill-block';
import { parseVoiceMessage } from '@visor/shared/speech/speech';

export const userLine = (message: string) => {
  const { text, notes, skill } = userText(message);

  return skill
    ? skillCommand(skill.name, skill.request)
    : [text, ...notes].filter(Boolean).join(' ');
};

export const userText = (message: string, outcome?: SendOutcome) => {
  const { text: unpicked, picks } = messagePicks(message);
  const { text: rest, files } = messageFiles(unpicked);
  const voice = parseVoiceMessage(rest);
  const skill = parseSkillBlock(rest);

  const notes = [
    ...picks.map((pick) => `From the browser: ${pick.title || pick.page}`),
    ...(voice ? ['Voice message'] : []),
  ];

  const written = hideCommentIds(voice?.words ?? skill?.request ?? rest);

  return { text: sentMessage(written, outcome).text, notes, skill, files };
};
