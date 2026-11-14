/** Past this, a voice reply ends early and points at the chat. */
const SPOKEN_LIMIT = 600;

const plainLine = (line: string) =>
  line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'the link in the chat')
    .replace(/(\*\*|__|\*|_|~~|`)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/[`*|]/g, '')
    .replace(/\p{Extended_Pictographic}️?/gu, '')
    .trim();

// Each line of a list or paragraph becomes its own sentence, so the voice pauses between them.
const sentence = (line: string) => (/[.!?:;,]$/.test(line) ? line : `${line}.`);

/** Markdown the way a voice reads it: no code, links, tables, markup or emoji, and kept short. */
export const speakable = (markdown: string, limit = SPOKEN_LIMIT) => {
  const text = markdown
    .replace(/```[\s\S]*?(?:```|$)/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))
    .map(plainLine)
    .filter(Boolean)
    .map(sentence)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length <= limit) return text;

  const cut = text.slice(0, limit).lastIndexOf('. ');

  return `${text.slice(0, cut > 0 ? cut + 1 : limit)} The rest is in the chat.`;
};
