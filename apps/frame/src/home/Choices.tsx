import { humanize } from '@visor/frame-shared/devices/entity-text';

import { choiceLayout } from './climate';

export const Choices = ({
  id,
  title,
  options,
  current,
  width,
  labelOf = humanize,
  onPick,
}: {
  id: string;
  title: string;
  options: readonly string[] | undefined;
  current: string | undefined;
  width: number;
  labelOf?: (option: string) => string;
  onPick: (option: string) => void;
}) => {
  if (!options || options.length < 2) return null;

  const labels = options.map(labelOf);
  const layout = choiceLayout(labels, width);

  return (
    <section aria-labelledby={id} className="detail-section">
      <h2 id={id}>{title}</h2>
      <div
        className={layout.kind === 'segments' ? 'segments is-stretch' : 'choices'}
        style={
          layout.kind === 'chips'
            ? { gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))` }
            : undefined
        }
        role="group"
        aria-labelledby={id}
      >
        {options.map((option, index) => (
          <button
            key={option}
            type="button"
            className={option === current ? 'segment is-on' : 'segment'}
            aria-pressed={option === current}
            onClick={() => onPick(option)}
          >
            {labels[index]}
          </button>
        ))}
      </div>
    </section>
  );
};
