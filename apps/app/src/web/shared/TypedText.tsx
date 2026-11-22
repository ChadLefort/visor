import { type CSSProperties, type FC, useEffect, useState } from 'react';

import { LETTER_MS } from './sentinel-eye';

import './assets/typed-text.css';

// The lines that have typed out since the page loaded, by their `once` name.
const typed = new Set<string>();

type TypedTextProps = {
  text: string;
  as?: 'h1' | 'p';
  id?: string;
  className?: string;
  /** Keep the caret blinking after the last letter, so a centred line stays centred on it. */
  keepCaret?: boolean;
  /** Types out only the first time a line by this name shows after the page loads, then stands still. */
  once?: string;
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
  once,
}) => {
  const [still] = useState(() => once !== undefined && typed.has(once));

  useEffect(() => {
    if (once !== undefined) typed.add(once);
  }, [once]);

  return (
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
};
