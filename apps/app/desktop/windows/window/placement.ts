import type { Display } from 'electrobun/main';

export const placedOn = (
  { workArea }: Pick<Display, 'workArea'>,
  size: { width: number; height: number },
) => {
  const width = Math.min(size.width, workArea.width);
  const height = Math.min(size.height, workArea.height);

  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
  };
};
