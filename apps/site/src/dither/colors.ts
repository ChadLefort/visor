export type Color = readonly [number, number, number];

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

export const readColors = (element: Element) => {
  const style = getComputedStyle(element);

  return (name: string): Color => {
    const hex = style.getPropertyValue(name).trim().slice(1);

    return [channel(hex, 0), channel(hex, 2), channel(hex, 4)];
  };
};
