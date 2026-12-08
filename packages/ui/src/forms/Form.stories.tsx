import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  FieldError,
  Form,
  Label,
  TextField,
} from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Input } from '../controls/controls';
import { ErrorNotice } from '../feedback/ErrorNotice';
import { PasswordField } from './PasswordField';
import '../controls/assets/checkbox.css';

type AccountFields = {
  name: string;
  password: string;
  confirmed: boolean;
};

const validateAccount = ({ name, password, confirmed }: AccountFields) => {
  const next: Record<string, string> = {};

  if (!name.trim()) next.name = 'Enter an owner name.';

  if (password.length < 12) next.password = 'Use at least 12 characters.';

  if (!confirmed) next.confirmed = 'Confirm that you stored the recovery key.';

  return next;
};

const useAccountForm = () => {
  const [values, setValues] = useState<AccountFields>({ name: '', password: '', confirmed: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const update = <K extends keyof AccountFields>(field: K, value: AccountFields[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!(field in current)) return current;

      return Object.fromEntries(Object.entries(current).filter(([key]) => key !== field));
    });
  };

  const onSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();

    const next = validateAccount(values);

    if (Object.keys(next).length > 0) {
      setErrors(next);
      setFormError('Fix the highlighted fields before continuing.');
      setSubmitted(false);

      return;
    }

    setErrors({});
    setFormError('');
    setSubmitted(true);
  };

  return { values, errors, formError, submitted, update, onSubmit };
};

const AccountForm = () => {
  const { values, errors, formError, submitted, update, onSubmit } = useAccountForm();

  return (
    <Form
      onSubmit={onSubmit}
      validationBehavior="aria"
      validationErrors={errors}
      style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: 380 }}
    >
      {formError && <ErrorNotice>{formError}</ErrorNotice>}
      <TextField
        name="name"
        className="field"
        value={values.name}
        onChange={(next) => update('name', next)}
        isInvalid={Boolean(errors.name)}
      >
        <Label>Owner name</Label>
        <Input placeholder="Chad" />
        <FieldError>{errors.name}</FieldError>
      </TextField>
      <PasswordField
        name="password"
        label="New password"
        description="12 to 128 characters."
        autoComplete="new-password"
        value={values.password}
        onChange={(next) => update('password', next)}
        showStrength
        disallow={values.name ? [values.name] : []}
        isInvalid={Boolean(errors.password)}
        errorMessage={errors.password}
      />
      <div className="field">
        <CheckboxField
          name="confirmed"
          isSelected={values.confirmed}
          onChange={(next) => update('confirmed', next)}
          isInvalid={Boolean(errors.confirmed)}
        >
          <CheckboxButton className="checkbox">
            <span className="checkbox-indicator" aria-hidden="true">
              <Check size={14} />
            </span>
            I saved the recovery key
          </CheckboxButton>
        </CheckboxField>
        {errors.confirmed && <span className="field-error">{errors.confirmed}</span>}
      </div>
      <div>
        <Button type="submit" className="button button-primary">
          Save credentials
        </Button>
      </div>
      {submitted && <p role="status">Credentials saved for {values.name}.</p>}
    </Form>
  );
};

const meta = {
  title: 'Patterns/Form',
  component: AccountForm,
} satisfies Meta<typeof AccountForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Validation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: 'Save credentials' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Fix the highlighted fields before continuing.',
    );
    await expect(canvas.getByText('Enter an owner name.')).toBeVisible();

    await userEvent.type(canvas.getByLabelText('Owner name'), 'Alex');
    await userEvent.type(canvas.getByLabelText('New password'), 'correct horse battery staple');
    await userEvent.click(canvas.getByRole('checkbox', { name: 'I saved the recovery key' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Save credentials' }));

    await expect(canvas.getByRole('status')).toHaveTextContent('Credentials saved for Alex.');
  },
};
