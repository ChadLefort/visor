// oxlint-disable-next-line visor/comments
// Cutting through a surrogate pair makes the iPhone's JSONDecoder refuse the whole Live Activity or alert.
export const clip = (text: string, max: number) => {
  if (text.length <= max) return text;

  const kept = text.slice(0, max - 1);

  return `${/[\uD800-\uDBFF]$/.test(kept) ? kept.slice(0, -1) : kept}…`;
};

export const firstLine = (text: string, max: number, fallback: string) =>
  clip(
    text
      .split('\n')
      .find((line) => line.trim())
      ?.trim() || fallback,
    max,
  );
