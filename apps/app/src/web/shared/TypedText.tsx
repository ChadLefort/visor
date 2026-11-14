import type { CSSProperties, FC } from 'react';

import { LETTER_MS } from './sentinel-eye';

import './assets/typed-text.css';

type TypedTextProps = { text: string; as?: 'h1' | 'p'; id?: string; className?: string };

/**
 * Text that types out a letter at a time in thin monospace, with the accent's block caret after it,
 * the way the launch video's outro types its name. The caret blinks twice after the last letter,
 * then goes.
 */
export const TypedText: FC<TypedTextProps> = ({ text, as: Tag = 'p', id, className }) => (
  <Tag
    id={id}
    className={className ? `typed-text ${className}` : 'typed-text'}
    style={{ '--letters': text.length, '--letter-ms': `${LETTER_MS}ms` } as CSSProperties}
  >
    <span className="typed-letters">{text}</span>
  </Tag>
);
