import { activeStep } from './brightness';

/** The quick steps as marks on a brightness track: across it, or up a tall bar. */
export const StepMarks = ({ steps, axis }: { steps: readonly number[]; axis: 'x' | 'y' }) =>
  steps.map((step) => (
    <span
      key={step}
      className={`level-mark is-${axis}`}
      style={axis === 'x' ? { left: `${step}%` } : { bottom: `${step}%` }}
    />
  ));

/** The quick steps as buttons, the one the light is at (within 2) shown as on. */
export const StepButtons = ({
  steps,
  level,
  onPick,
}: {
  steps: readonly number[];
  level: number;
  onPick: (value: number) => void;
}) => {
  const at = activeStep(level, steps);

  return (
    <div className="level-steps" role="group" aria-label="Brightness steps">
      {steps.map((step) => (
        <button
          key={step}
          type="button"
          className={step === at ? 'preset is-on' : 'preset'}
          aria-pressed={step === at}
          onClick={() => onPick(step)}
        >
          {step}
        </button>
      ))}
    </div>
  );
};
