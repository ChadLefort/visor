/**
 * The owner's scale, compact to large, multiplies the frame's sizes rather than zooming the page,
 * so text stays crisp. At build time every length in the frame's stylesheets becomes
 * `calc(<n>px * var(--scale))`, `--scale` being set on `:root` from the layout. Hairlines of 2 px
 * or less stay as they are, and text never drops below 16 px, or below its own size when smaller.
 * A length in `rem` is left alone, for what must not scale.
 */

const LENGTH = /(-?)(\d*\.?\d+)px\b/g;
// An at-rule's prelude, like `@container (max-width: 380px)`, which stays as written: a card's
// size doesn't follow the scale. Otherwise a declaration.
const DECLARATION = /(@[\w-]+[^{;]*)|([\w-]+)(\s*:\s*)([^;{}]+)/g;

const scaled = (value: string) =>
  value.replace(LENGTH, (whole, sign: string, number: string) =>
    Number(number) <= 2 ? whole : `calc(${sign}${number}px * var(--scale))`,
  );

const fontSize = (value: string) => {
  const size = /^\s*(\d*\.?\d+)px\s*$/.exec(value)?.[1];

  if (size) return `max(${Math.min(Number(size), 16)}px, calc(${size}px * var(--scale)))`;

  // A size that follows the card, like `clamp(18px, 7cqmin, 28px)`, keeps its smallest at 16 px too.
  const smallest = Math.min(...[...value.matchAll(LENGTH)].map(([, , number]) => Number(number)));

  return `max(${Math.min(smallest, 16)}px, ${scaled(value)})`;
};

/** A stylesheet with its lengths following `--scale`. */
export const scaleCss = (css: string) =>
  css.replace(
    DECLARATION,
    (whole, prelude: string | undefined, property: string, colon: string, value: string) => {
      if (prelude || !value.includes('px') || property.startsWith('--')) return whole;

      return `${property}${colon}${property === 'font-size' ? fontSize(value) : scaled(value)}`;
    },
  );

/** A length as it follows `--scale`, for tokens and inline sizes. */
export const scaledLength = (value: string) => scaled(value);
