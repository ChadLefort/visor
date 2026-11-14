import { typedText, typingTime } from './typed';

/**
 * A line typing out behind the teal block cursor, which blinks once the line is done. `elapsed` is
 * seconds since it started typing.
 */
export const TypedLine = ({ text, elapsed }: { text: string; elapsed: number }) => {
  const done = elapsed >= typingTime(text);
  const blinkOff = done && Math.floor(elapsed * 2.4) % 2 === 1;

  return (
    <>
      <span aria-hidden="true">{typedText(text, elapsed)}</span>
      <span className="visually-hidden">{text}</span>
      <i className="type-cursor" aria-hidden="true" style={{ opacity: blinkOff ? 0 : 1 }} />
    </>
  );
};
