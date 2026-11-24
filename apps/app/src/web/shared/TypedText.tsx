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
  still?: boolean;
};

/**
 * Types out a letter at a time in thin monospace with the accent's block caret, like the launch
 * video's outro. The caret blinks twice after the last letter, then goes, unless `keepCaret`.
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
