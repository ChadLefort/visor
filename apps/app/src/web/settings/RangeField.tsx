import { type FC, type FormEvent, type ReactNode, useId } from 'react';

export type RangeEnd = 'start' | 'end';

type RangeFieldProps = {
  /** Names the range, like "Port range"; each field keeps its own name for screen readers. */
  label: string;
  /** Each end's field, given the ids of the summary and error so its input reads them too. */
  start: (describedBy: string | undefined) => ReactNode;
  end: (describedBy: string | undefined) => ReactNode;
  /** What the range amounts to, like "1,000 ports", beside the fields. */
  summary?: ReactNode;
  error?: string;
  /** The text in an end's box as it's typed, before the field commits it on blur or Enter. */
  onType?: (end: RangeEnd, text: string) => void;
};

const typed = (event: FormEvent<HTMLElement>) =>
  event.target instanceof HTMLInputElement ? event.target.value : undefined;

/**
 * Two fields that make one range, side by side with "to" between, under one label. The error
 * covers the pair, so it shows once under both.
 */
export const RangeField: FC<RangeFieldProps> = ({ label, start, end, summary, error, onType }) => {
  const ids = { label: useId(), summary: useId(), error: useId() };

  const describedBy =
    [summary && ids.summary, error && ids.error].filter(Boolean).join(' ') || undefined;

  const watch = (side: RangeEnd) => (event: FormEvent<HTMLElement>) => {
    const text = typed(event);

    if (text !== undefined) onType?.(side, text);
  };

  return (
    <div role="group" className="field range-field" aria-labelledby={ids.label}>
      <span id={ids.label} className="field-label">
        {label}
      </span>
      <div className="range-field-row">
        <div className="range-field-end" onInput={watch('start')}>
          {start(describedBy)}
        </div>
        <span className="range-field-to" aria-hidden="true">
          to
        </span>
        <div className="range-field-end" onInput={watch('end')}>
          {end(describedBy)}
        </div>
        {summary && (
          <span id={ids.summary} className="range-field-summary">
            {summary}
          </span>
        )}
      </div>
      {error && (
        <span id={ids.error} className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
};
