import { Minus, Plus } from 'lucide-react';
import { useId, useRef } from 'react';
import type { FC, PointerEvent, ReactNode } from 'react';
import { Button, FieldError, Group, Label, NumberField, useLocale } from 'react-aria-components';
import type { NumberFieldProps } from 'react-aria-components';

import { Input } from '../controls/controls';

type Unit = string | { one: string; other: string };

type UnitNumberFieldProps = Omit<NumberFieldProps, 'children' | 'className'> & {
  label: string;
  labelHidden?: boolean;
  unit?: Unit;
  description?: ReactNode;
  steppers?: boolean;
  placeholder?: string;
  className?: string;
};

const MIN_CHARS = 2;
const MAX_CHARS = 12;
const UNBOUNDED_CHARS = 6;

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

const focusValue = (event: PointerEvent<HTMLElement>, input: HTMLInputElement | null) => {
  if (!(event.target instanceof Element) || event.target.closest('input, button')) return;

  event.preventDefault();
  input?.focus();
};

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
            className="field-box field-ring unit-number-group"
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
