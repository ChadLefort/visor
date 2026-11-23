import { localImagePath } from '@visor/shared/images/local-images';
import { parseVoiceMessage } from '@visor/shared/speech';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import { toolOutputText } from '@visor/shared/tool-output';
import type { Message } from '@visor/shared/types';

import { clip } from '@/server/chats/text';
import type { Question } from '@/server/chats/turn-end';
import { lastAssistantText } from '@/server/chats/turn-end';

/** Discord rejects longer messages. */
const LIMIT = 2000;

/** Discord takes up to ten files a message. */
const MAX_FILES = 10;

/** A Markdown image of a picture on this machine, which Discord gets as an attached file. */
const LOCAL_IMAGE = /!\[[^\]]*\]\((?:file:\/\/)?(\/[^)\s]+\.(?:png|jpe?g|gif|webp))\)/gi;

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

// Discord can't draw tables, so each row becomes a bold heading over its values, like Hermes.
const tableToBullets = (rows: string[]) => {
  const headers = cells(rows[0] ?? '');

  return rows
    .slice(2)
    .map((row, index) => {
      const values = cells(row);
      const heading = values[0] || `Row ${index + 1}`;

      const bullets = headers
        .slice(1)
        .map((header, column) => `• ${header}: ${values[column + 1] ?? ''}`);

      return [`**${heading}**`, ...bullets].join('\n');
    })
    .join('\n\n');
};

const formatLine = (line: string) => {
  const heading = /^#{4,6}\s+(.+)$/.exec(line);

  if (heading) return `**${heading[1]}**`;

  // Discord shows rules as text. Local pictures go along as files, and any other image is better
  // as a plain link.
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return '';

  return line
    .replace(LOCAL_IMAGE, '')
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)\)/g,
      (_match, alt: string, url: string) => `[${alt || url}](${url})`,
    );
};

/** Markdown as Discord renders it; code blocks pass through untouched. */
export const discordMarkdown = (text: string) => {
  const lines = text.split('\n');
  const out: string[] = [];
  let fenced = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';

    if (FENCE.test(line)) {
      fenced = !fenced;
      out.push(line);
      continue;
    }

    const next = lines[index + 1];

    if (!fenced && line.includes('|') && next !== undefined && TABLE_SEPARATOR.test(next)) {
      let end = index + 2;

      while (end < lines.length && lines[end]?.includes('|')) end++;

      out.push(tableToBullets(lines.slice(index, end)));
      index = end - 1;
      continue;
    }

    out.push(fenced ? line : formatLine(line));
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const openFence = (text: string) => {
  let open: string | undefined;

  for (const line of text.split('\n')) if (FENCE.test(line)) open = open ? undefined : line.trim();

  return open;
};

// Splits at paragraph, then line, then word breaks so each piece fits one message. A code block
// cut in two is closed and reopened, so both halves still render as code.
export const chunks = (text: string) => {
  const pieces: string[] = [];
  let rest = text.trim();

  while (rest.length > LIMIT) {
    const window = rest.slice(0, LIMIT - 20);

    const cut =
      [window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf(' ')].find(
        (index) => index > LIMIT / 2,
      ) ?? window.length;

    const piece = rest.slice(0, cut).trimEnd();
    const fence = openFence(piece);

    pieces.push(fence ? `${piece}\n\`\`\`` : piece);
    rest = `${fence ? `${fence}\n` : ''}${rest.slice(cut).trimStart()}`;
  }

  return rest ? [...pieces, rest] : pieces;
};

/** What Discord shows for a finished turn: its last reply, or the error that ended it. */
export const replyText = (messages: Message[]) => {
  const reply = lastAssistantText(messages);

  if (reply) return discordMarkdown(reply);

  const error = messages.findLast((message) => message.error && message.text.trim());

  return error ? `⚠️ Visor ran into a problem: ${error.text.trim()}` : '';
};

/** The local pictures the last reply shows, outside code blocks, to attach to it. */
export const replyImages = (messages: Message[]) => {
  const text = lastAssistantText(messages) ?? '';
  const paths = new Set<string>();
  let fenced = false;

  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced)
      for (const [, path] of line.matchAll(LOCAL_IMAGE)) {
        // Markdown links escape spaces and the like, so `%20` in a path is a space on disk.
        const file = path && localImagePath(path);

        if (file) paths.add(file);
      }
  }

  return [...paths].slice(0, MAX_FILES);
};

/** What each of the turn's voice notes said, in order, to post after the reply. */
export const voiceNotes = (messages: Message[]) =>
  messages.flatMap((message) => {
    if (
      message.toolName !== TOOL_NAMES.voice_note ||
      message.toolPhase !== 'result' ||
      message.error
    )
      return [];

    const note = parseVoiceMessage(toolOutputText(message.text));

    return note?.words ? [note.words] : [];
  });

export const questionText = ({ question, options }: Question) =>
  [
    `❓ **${question}**`,
    ...options.map(
      (option, index) =>
        `${index + 1}. ${option.label}${option.description ? `: ${option.description}` : ''}`,
    ),
    '',
    'Pick one, or reply with your own answer.',
  ].join('\n');

/** Discord caps button labels at 80 characters. */
export const buttonLabel = (index: number, label: string) => {
  const text = `${index + 1}. ${label}`;

  return clip(text, 80);
};
