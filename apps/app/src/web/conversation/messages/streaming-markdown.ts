// At any indentation, since a fence inside a list item is still a fence.
const FENCE = /^(\s*)(`{3,}|~{3,})/;

export type Fence = { marker: string; indent: number };

export const fenceAt = (line: string): Fence | undefined => {
  const match = FENCE.exec(line);

  return match ? { marker: match[2] ?? '', indent: match[1]?.length ?? 0 } : undefined;
};

// A fence closes on a line of only its own character, at least as long as the one that opened it
// and indented less than four spaces past it; further in, it's text inside the block.
export const closes = (line: string, fence: Fence) => {
  const closer = fenceAt(line);

  if (!closer || line.trim() !== closer.marker) return false;

  return (
    closer.marker.startsWith(fence.marker.charAt(0)) &&
    closer.marker.length >= fence.marker.length &&
    closer.indent < fence.indent + 4
  );
};

/**
 * Splits a streaming reply at its last blank line outside a code fence that the next line starts
 * at the margin after; an indented line still belongs to the list or code above it. The head is
 * settled and stays the same as the reply grows, so only the tail needs parsing again.
 */
export const splitStreaming = (text: string) => {
  let fence: Fence | undefined;
  let split = 0;
  let blank: number | undefined;
  let offset = 0;

  for (const line of text.split('\n')) {
    const end = offset + line.length + 1;

    if (fence) {
      if (closes(line, fence)) fence = undefined;
    } else if (!line.trim()) {
      // The last line is still arriving, so it only counts once its newline has.
      if (end <= text.length) blank = end;
    } else {
      if (blank !== undefined && !/^\s/.test(line)) split = blank;

      blank = undefined;
      fence = fenceAt(line);
    }

    offset = end;
  }

  return { head: text.slice(0, split), tail: text.slice(split) };
};
