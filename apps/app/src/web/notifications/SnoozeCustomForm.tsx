import { useForm, useSelector } from '@tanstack/react-form';
import {
  localDateTime,
  parseLocalSnooze,
  SNOOZE_TIME_PROBLEM,
} from '@visor/shared/notifications/snooze-options';
import { Input } from '@visor/ui/controls/controls';
import { useRef } from 'react';
import type { FC } from 'react';
import { Button, FieldError, Form, Label, Text, TextField } from 'react-aria-components';

type SnoozeCustomFormProps = {
  initialDate: Date;
  isPending: boolean;
  onSubmit: (date: Date) => void;
};

const useSnoozeForm = ({ initialDate, onSubmit }: SnoozeCustomFormProps) => {
  const input = useRef<HTMLInputElement>(null);

  // A date that doesn't parse shows its error once submitted, until the next edit.
  const form = useForm({
    defaultValues: { at: localDateTime(initialDate) },
    validators: {
      onSubmit: ({ value }) => (parseLocalSnooze(value.at) ? undefined : 'Invalid date'),
    },
    onSubmitInvalid: () => input.current?.focus(),
    onSubmit: ({ value }) => {
      const date = parseLocalSnooze(value.at);

      if (date) onSubmit(date);
    },
  });

  const invalid = useSelector(form.store, (state) => Boolean(state.errorMap.onSubmit));

  return { form, input, invalid };
};

export const SnoozeCustomForm: FC<SnoozeCustomFormProps> = (props) => {
  const { isPending } = props;
  const { form, input, invalid } = useSnoozeForm(props);

  return (
    <Form
      className="snooze-custom"
      validationBehavior="aria"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="at">
        {(field) => (
          <TextField
            className="field"
            value={field.state.value}
            onChange={field.handleChange}
            isRequired
            isInvalid={invalid}
            isDisabled={isPending}
            autoFocus
          >
            <Label>Date and time</Label>
            <Input ref={input} className="input" type="datetime-local" />
            <Text slot="description" className="field-hint">
              Your local time
            </Text>
            <FieldError>{SNOOZE_TIME_PROBLEM}</FieldError>
          </TextField>
        )}
      </form.Field>
      <Button className="button button-primary" type="submit" isDisabled={isPending}>
        {isPending ? 'Snoozing…' : 'Snooze until then'}
      </Button>
    </Form>
  );
};
