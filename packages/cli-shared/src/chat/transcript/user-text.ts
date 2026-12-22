import { messagePicks } from '@visor/shared/browser/browser-pick';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { messageFileContext } from '@visor/shared/code/file-context';
import { messageFiles } from '@visor/shared/composer/uploads';
import { parseSkillBlock } from '@visor/shared/skills/skill-block';
import { parseVoiceMessage } from '@visor/shared/speech/speech';

export const userText = (message: string): { text: string; notes: string[] } => {
  const { text: unpicked, picks } = messagePicks(messageFileContext(message).text);
  const { text: rest, files } = messageFiles(unpicked);
  const voice = parseVoiceMessage(rest);
  const skill = parseSkillBlock(rest);

  const notes = [
    ...picks.map((pick) => `From the browser: ${pick.title || pick.page}`),
    ...files.map((file) => `${file.name} · ${file.size}`),
    ...(voice ? ['Voice message'] : []),
    ...(skill ? [`Skill: ${skill.name}`] : []),
  ];

  return { text: hideCommentIds(voice?.words ?? skill?.request ?? rest), notes };
};
