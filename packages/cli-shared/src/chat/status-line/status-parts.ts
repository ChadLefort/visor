export type StatusSpan = { text: string; color: string };

export type StatusPart = {
  id: string;
  rank: number;
  spans: StatusSpan[];
  onPress?: () => void;
};

export const STATUS_GAP = 3;

const widthOf = (parts: readonly StatusPart[]) =>
  parts.reduce(
    (total, { spans }) => total + spans.reduce((sum, { text }) => sum + Bun.stringWidth(text), 0),
    Math.max(0, parts.length - 1) * STATUS_GAP,
  );

export const fittingParts = (parts: readonly StatusPart[], room: number): StatusPart[] => {
  if (parts.length < 2 || widthOf(parts) <= room) return [...parts];

  const least = parts.reduce((found, part) => (part.rank > found.rank ? part : found));

  return fittingParts(
    parts.filter((part) => part !== least),
    room,
  );
};
