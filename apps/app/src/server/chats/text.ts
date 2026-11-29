export const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export const firstLine = (text: string, max: number, fallback: string) =>
  clip(
    text
      .split('\n')
      .find((line) => line.trim())
      ?.trim() || fallback,
    max,
  );
