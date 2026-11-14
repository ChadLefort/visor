import { messagePicks } from '@visor/shared/browser-pick';
import { hideCommentIds } from '@visor/shared/code/comment-ids';
import { parseVoiceMessage } from '@visor/shared/speech';
import type { Message, TicketStage } from '@visor/shared/types';
import { messageFiles } from '@visor/shared/uploads';

import { skillInvocation } from './messages/skill-presentation';
import { stageContext } from './presentation';

/** Marks a turn the outline lists, for scrolling to and tracking where the reader is. */
export const OUTLINE_ANCHOR = 'data-outline-anchor';

export type OutlineItem = {
  index: number;
  kind: 'user' | 'stage';
  label: string;
};

const preview = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();

  return line.length > 100 ? `${line.slice(0, 100)}…` : line || 'Empty message';
};

// Skills, voice messages and attached files read as what was asked, not as the text behind them.
const userText = (message: string): string => {
  const picked = messagePicks(message);

  if (picked.picks.length)
    return [
      picked.text && userText(picked.text),
      ...picked.picks.map((pick) => `🎯 ${pick.source ?? pick.selector ?? pick.page}`),
    ]
      .filter(Boolean)
      .join(' ');

  const { text, files } = messageFiles(message);

  if (files.length)
    return [text, ...files.map((file) => `📎 ${file.name}`)].filter(Boolean).join(' ');

  const skill = skillInvocation(text);

  if (skill) return `/skill:${skill.name} ${skill.request}`;

  const voice = parseVoiceMessage(text);

  return voice ? `🎙️ ${voice.words}` : hideCommentIds(text);
};

export const conversationOutline = (
  messages: Message[],
  stages: readonly TicketStage[] = [],
): OutlineItem[] =>
  messages.flatMap<OutlineItem>((message, index) => {
    const context = stageContext(message, stages);

    if (context)
      return [
        {
          index,
          kind: 'stage' as const,
          label: `Workflow · ${context.stage}: ${preview(context.ticket)}`,
        },
      ];

    // Stage instructions show above; reports from background subagents aren't the owner's.
    if (message.role !== 'user' || message.source) return [];

    return [{ index, kind: 'user' as const, label: `User: ${preview(userText(message.text))}` }];
  });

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

/** Close enough to the end to count as reading the latest output. */
export const atLatest = (viewport: ScrollPosition) =>
  viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 96;
