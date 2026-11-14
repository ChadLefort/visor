import { Minus, Plus } from 'lucide-react';
import { type FC, type PointerEvent, type ReactNode, useId, useRef } from 'react';
import {
  FieldError,
  Group,
  Label,
  NumberField,
  type NumberFieldProps,
  useLocale,
} from 'react-aria-components';

import { Button, Input } from './controls';

/** A unit's word, or its singular and plural when the value can be one. */
type Unit = string | { one: string; other: string };

type UnitNumberFieldProps = Omit<NumberFieldProps, 'children' | 'className'> & {
  label: string;
  /** Keeps the label for screen readers only, for a field that a group's own label names. */
  labelHidden?: boolean;
  /** Shown in the box after the value and read after it, like "5 minutes". */
  unit?: Unit;
  description?: ReactNode;
  /** Shows − and + buttons beside the value. Arrow and Page keys step either way. */
  steppers?: boolean;
  placeholder?: string;
  /** Classes added to the shared `field` class. */
  className?: string;
};

const MIN_CHARS = 2;
const MAX_CHARS = 12;
const UNBOUNDED_CHARS = 6;

// Wide enough for the longest value the field allows, as the field formats it, and no wider.
const valueChars = (
  locale: string,
  placeholder: string | undefined,
  { minValue, maxValue, formatOptions }: NumberFieldProps,
) => {
  const format = new Intl.NumberFormat(locale, formatOptions);
  const bounds = [minValue, maxValue].filter((bound) => bound !== undefined);
  const lengths = [...bounds.map((bound) => format.format(bound).length), placeholder?.length ?? 0];
  const longest = Math.max(...lengths, maxValue === undefined ? UNBOUNDED_CHARS : 0);

  return Math.min(Math.max(longest, MIN_CHARS), MAX_CHARS);
};

const unitForms = (unit: Unit) => (typeof unit === 'string' ? [unit] : [unit.one, unit.other]);

const unitText = (unit: Unit, value: number, locale: string) => {
  if (typeof unit === 'string') return unit;

  return new Intl.PluralRules(locale).select(value) === 'one' ? unit.one : unit.other;
};

type UnitWordProps = { id: string; unit: Unit; value: number };

// Every form of the unit shares one cell, so the box keeps the longest one's width and the + stepper
// stays put as the value moves between one and many. Only the form showing is read.
const UnitWord: FC<UnitWordProps> = ({ id, unit, value }) => {
  const { locale } = useLocale();
  const shown = unitText(unit, value, locale);

  return (
    <span className="unit-number-unit" aria-hidden="true">
      {unitForms(unit).map((form) => (
        <span key={form} id={form === shown ? id : undefined} data-shown={form === shown}>
          {form}
        </span>
      ))}
    </span>
  );
};

// A press anywhere in the box that isn't on a stepper puts the caret in the value.
const focusValue = (event: PointerEvent<HTMLElement>, input: HTMLInputElement | null) => {
  if (!(event.target instanceof Element) || event.target.closest('input, button')) return;

  event.preventDefault();
  input?.focus();
};

/**
 * A number in a compact box sized to its range, with its unit inside on the right. Screen readers
 * hear the unit right after the value, then any description and error.
 */
export const UnitNumberField: FC<UnitNumberFieldProps> = ({
  label,
  labelHidden = false,
  unit,
  description,
  steppers = false,
  placeholder,
  className,
  ...props
}) => {
  const { locale } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const ids = { unit: useId(), description: useId(), error: useId() };

  // React Aria puts its own description and error ahead of anything passed in, so the field builds
  // the whole list itself to read the unit first.
  const describedBy = [
    unit && ids.unit,
    description && ids.description,
    ids.error,
    props['aria-describedby'],
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <NumberField {...props} className={className ? `field ${className}` : 'field'}>
      {({ state }) => (
        <>
          <Label className={labelHidden ? 'sr-only' : undefined}>{label}</Label>
          <Group
            className="unit-number-group"
            onPointerDown={(event) => focusValue(event, input.current)}
          >
            {steppers && (
              <Button slot="decrement" className="icon-button unit-number-step">
                <Minus size={15} aria-hidden="true" />
              </Button>
            )}
            <Input
              ref={input}
              placeholder={placeholder}
              aria-describedby={describedBy}
              style={{ width: `${valueChars(locale, placeholder, props)}ch` }}
            />
            {unit && <UnitWord id={ids.unit} unit={unit} value={state.numberValue} />}
            {steppers && (
              <Button slot="increment" className="icon-button unit-number-step">
                <Plus size={15} aria-hidden="true" />
              </Button>
            )}
          </Group>
          {description && (
            <span id={ids.description} className="field-description">
              {description}
            </span>
          )}
          <div id={ids.error} className="unit-number-error">
            <FieldError />
          </div>
        </>
      )}
    </NumberField>
  );
};
