import { useId } from 'react';
import type { FC, InputEvent, ReactNode } from 'react';

type RangeEnd = 'start' | 'end';

type RangeFieldProps = {
  label: string;
  start: (describedBy: string | undefined) => ReactNode;
  end: (describedBy: string | undefined) => ReactNode;
  summary?: ReactNode;
  error?: string;
  onType?: (end: RangeEnd, text: string) => void;
};

const typed = (event: InputEvent<HTMLElement>) =>
  event.target instanceof HTMLInputElement ? event.target.value : undefined;

export const RangeField: FC<RangeFieldProps> = ({ label, start, end, summary, error, onType }) => {
  const ids = { label: useId(), summary: useId(), error: useId() };

  const describedBy =
    [summary && ids.summary, error && ids.error].filter(Boolean).join(' ') || undefined;

  const watch = (side: RangeEnd) => (event: InputEvent<HTMLElement>) => {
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
