/** Past this, a voice reply ends early and points at the chat. */
export const SPOKEN_LIMIT = 600;

const plainLine = (line: string) =>
  line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '')
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/https?:\/\/\S+/g, 'the link in the chat')
    .replaceAll(/(\*\*|__|\*|_|~~|`)(\S(?:.*?\S)?)\1/g, '$2')
    .replaceAll(/[`*|]/g, '')
    .replaceAll(/\p{Extended_Pictographic}️?/gu, '')
    .trim();

const sentence = (line: string) => (/[.!?:;,]$/.test(line) ? line : `${line}.`);

export const speakable = (markdown: string, limit = SPOKEN_LIMIT) => {
  const text = markdown
    .replaceAll(/```[\s\S]*?(?:```|$)/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))
    .map(plainLine)
    .filter(Boolean)
    .map(sentence)
    .join(' ')
    .replaceAll(/\s+/g, ' ')
    .trim();

  if (text.length <= limit) return text;

  const cut = text.slice(0, limit).lastIndexOf('. ');

  return `${text.slice(0, cut > 0 ? cut + 1 : limit)} The rest is in the chat.`;
};
