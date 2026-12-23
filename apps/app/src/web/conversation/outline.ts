import { messagePicks } from '@visor/shared/browser/browser-pick';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { messageFiles } from '@visor/shared/composer/uploads';
import { parseSkillBlock, skillCommand } from '@visor/shared/skills/skill-block';
import { parseVoiceMessage } from '@visor/shared/speech/speech';
import { conversationTurns, turnPreview } from '@visor/shared/transcript/conversation-turns';

export const OUTLINE_ANCHOR = 'data-outline-anchor';

export type OutlineItem = {
  index: number;
  kind: 'user' | 'stage';
  label: string;
};

export const userLine = (message: string): string => {
  const picked = messagePicks(message);

  if (picked.picks.length) {
    return [
      picked.text && userLine(picked.text),
      ...picked.picks.map((pick) => `🎯 ${pick.source ?? pick.selector ?? pick.page}`),
    ]
      .filter(Boolean)
      .join(' ');
  }

  const { text, files } = messageFiles(message);

  if (files.length) {
    return [text, ...files.map((file) => `📎 ${file.name}`)].filter(Boolean).join(' ');
  }

  const skill = parseSkillBlock(text);

  if (skill) return skillCommand(skill.name, skill.request);

  const voice = parseVoiceMessage(text);

  return voice ? `🎙️ ${voice.words}` : hideCommentIds(text);
};

export const conversationOutline = (
  messages: readonly Message[],
  stages?: readonly TicketStage[],
): OutlineItem[] =>
  conversationTurns(messages, stages).map(({ index, kind, lead, text }) => ({
    index,
    kind,
    label: `${lead}${turnPreview(kind === 'user' ? userLine(text) : text)}`,
  }));

/**
 * The last anchor at or above `threshold`, or the first; at the latest output, the last anchor,
 * since the turn the reader is on can start below the threshold there. Anchors run down the page, so
 * they're measured from the bottom up: following the latest output, that's one or two of them.
 */
export const outlineLocation = <Anchor extends { id: string }>(
  anchors: Anchor[],
  top: (anchor: Anchor) => number,
  threshold: number,
  latest: boolean,
) =>
  (
    (latest ? anchors.at(-1) : undefined) ??
    anchors.findLast((anchor) => top(anchor) <= threshold) ??
    anchors[0]
  )?.id ?? '';

export type ScrollPosition = { scrollHeight: number; scrollTop: number; clientHeight: number };

export const atLatest = (viewport: ScrollPosition) =>
  viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 96;
