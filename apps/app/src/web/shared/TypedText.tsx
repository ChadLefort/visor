import { LETTER_MS } from '@visor/brand/intro';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { FC } from 'react';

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
    style={cssVars({ '--letters': text.length, '--letter-ms': `${LETTER_MS}ms` })}
  >
    <span className="typed-letters">{text}</span>
  </Tag>
);
