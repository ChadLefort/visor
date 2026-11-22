import { LETTER_MS } from '@visor/brand/intro';
import type { CSSProperties, FC } from 'react';

import './assets/typed-text.css';

type TypedTextProps = {
  text: string;
  as?: 'h1' | 'p';
  id?: string;
  className?: string;
  /** Keep the caret blinking after the last letter, so a centred line stays centred on it. */
  keepCaret?: boolean;
  /** Shows the whole line at once, as when it has typed out before. */
  still?: boolean;
};

/**
 * Text that types out a letter at a time in thin monospace, with the accent's block caret after it,
 * the way the launch video's outro types its name. The caret blinks twice after the last letter,
 * then goes, unless `keepCaret` keeps it blinking.
 */
export const TypedText: FC<TypedTextProps> = ({
  text,
  as: Tag = 'p',
  id,
  className,
  keepCaret = false,
  still = false,
}) => (
  <Tag
    id={id}
    className={[
      'typed-text',
      keepCaret && 'typed-text-kept',
      still && 'typed-text-still',
      className,
    ]
      .filter(Boolean)
      .join(' ')}
    style={{ '--letters': text.length, '--letter-ms': `${LETTER_MS}ms` } as CSSProperties}
  >
    <span className="typed-letters">{text}</span>
  </Tag>
);
