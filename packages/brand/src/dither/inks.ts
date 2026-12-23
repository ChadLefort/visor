export type Color = readonly [number, number, number];

const brightness = ([red, green, blue]: Color) => red + green + blue;

export const sentinelInks = ({
  page,
  text,
  dim,
  accent,
}: Record<'page' | 'text' | 'dim' | 'accent', Color>) => {
  const [shell, dark] = brightness(text) > brightness(page) ? [text, page] : [page, text];

  const shade: Color = [
    Math.round(dark[0] * 0.55),
    Math.round(dark[1] * 0.55),
    Math.round(dark[2] * 0.55),
  ];

  return { accent, dim, shell, shade, hollow: shell === text ? page : dim };
};
