import { choiceLayout, humanize } from './climate';

/**
 * A set of choices, like a thermostat's modes or a vacuum's suction: a segmented row when every
 * name fits whole in `width`, else a wrapping grid of chips, with the current one marked as the
 * segmented control marks it.
 */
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
  /** The panel's width inside its padding, for laying out the choices. */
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
