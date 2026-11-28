/** A thinking trace past either of these folds to its first lines until the reader opens it. */
export const THINKING_FOLD = { lines: 4, characters: 480 } as const;

export const foldsThinking = (text: string) => {
  const trimmed = text.trim();

  return (
    trimmed.length > THINKING_FOLD.characters || trimmed.split('\n').length > THINKING_FOLD.lines
  );
};
