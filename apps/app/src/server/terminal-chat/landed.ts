import type { TerminalChatQueued, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';

const flat = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

const findSegment = (haystack: string, needle: string) => {
  for (let from = 0; ;) {
    const index = haystack.indexOf(needle, from);

    if (index === -1) return -1;

    const before = index === 0 || haystack[index - 1] === ' ';
    const end = index + needle.length;
    const after = end === haystack.length || haystack[end] === ' ';

    if (before && after) return index;

    from = index + 1;
  }
};

export const sameText = (a: TerminalChatSent, b: TerminalChatSent) => flat(a.text) === flat(b.text);

// oxlint-disable-next-line visor/comments -- Claude Code and Antigravity can reorder or merge queued prompts into one user turn
/** What still waits once `landed` reached the agent, which can take messages out of order or several as one. */
export const withoutLanded = <T extends TerminalChatQueued>(
  prompts: readonly T[],
  landed: TerminalChatSent,
): T[] => {
  let remaining = flat(landed.text);
  let remainingImages = landed.images;
  const taken = new Set<string>();

  for (const prompt of prompts) {
    const needle = flat(prompt.text);

    if (!needle) continue;

    const index = findSegment(remaining, needle);

    if (index === -1) continue;

    remaining = `${remaining.slice(0, index)} ${remaining.slice(index + needle.length)}`;
    remainingImages = Math.max(0, remainingImages - prompt.images);
    taken.add(prompt.id);
  }

  for (const prompt of prompts) {
    if (taken.has(prompt.id) || flat(prompt.text) || prompt.images <= 0) continue;

    if (remainingImages < prompt.images) continue;

    remainingImages -= prompt.images;
    taken.add(prompt.id);
  }

  return prompts.filter(({ id }) => !taken.has(id));
};
