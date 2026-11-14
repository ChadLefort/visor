import { useForm, useSelector } from '@tanstack/react-form';
import {
  CurrentPasswordSchema,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/form';
import type { FC } from 'react';
import { FieldError, Form, Label, Text, TextField } from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';

import { isNewOwnerPassword } from './authentication';

type PasswordChangeProps = {
  disabled: boolean;
  pending: boolean;
  connected: boolean;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};

type PasswordDraft = { current: string; password: string; confirmation: string };

const passwordProblem = ({ current, password, confirmation }: PasswordDraft) => {
  if (!CurrentPasswordSchema.safeParse(current).success) return 'Enter your current password.';

  if (!isNewOwnerPassword(password)) return 'Enter 12 to 128 characters.';

  return password === confirmation ? undefined : 'Passwords do not match.';
};

const usePasswordForm = ({ disabled, onChangePassword }: PasswordChangeProps) => {
  const form = useForm({
    ...draftForm({ current: '', password: '', confirmation: '' }, passwordProblem),
    onSubmit: ({ value, formApi }) => {
      if (disabled) return;

      resetDraft(formApi);
      void onChangePassword(value.current, value.password);
    },
  });

  const valid = useSelector(form.store, (state) => state.canSubmit);

  const mismatch = useSelector(
    form.store,
    ({ values }) => Boolean(values.confirmation) && values.password !== values.confirmation,
  );

  return { form, valid, mismatch };
};

type PasswordChangeFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  current?: boolean;
  description?: string;
};

const PasswordChangeField: FC<PasswordChangeFieldProps> = ({
  label,
  value,
  onChange,
  disabled,
  current,
  description,
}) => (
  <TextField
    className="field"
    type="password"
    autoComplete={current ? 'current-password' : 'new-password'}
    value={value}
    onChange={onChange}
    isDisabled={disabled}
    isRequired
    minLength={current ? undefined : PASSWORD_MIN_LENGTH}
    maxLength={PASSWORD_MAX_LENGTH}
    data-setting-field
  >
    <Label>{label}</Label>
    <PasswordInput isDisabled={disabled} />
    {description && <Text slot="description">{description}</Text>}
    <FieldError />
  </TextField>
);

export const PasswordChange: FC<PasswordChangeProps> = (props) => {
  const { disabled, pending, connected } = props;
  const { form, valid, mismatch } = usePasswordForm(props);

  return (
    <Form method="post" onSubmit={onDraftSubmit(form)}>
      <fieldset
        className="settings-section authentication-group"
        data-setting-id="account.password"
      >
        <legend>Change password</legend>
        <p className="settings-section-description">Signs out your other password sessions.</p>
        {!connected && <p>Password changes are unavailable.</p>}
        <form.Field name="current">
          {(field) => (
            <PasswordChangeField
              label="Current password"
              value={field.state.value}
              onChange={field.handleChange}
              disabled={disabled}
              current
            />
          )}
        </form.Field>
        <form.Field name="password">
          {(field) => (
            <PasswordChangeField
              label="New password"
              value={field.state.value}
              onChange={field.handleChange}
              disabled={disabled}
              description="12 to 128 characters."
            />
          )}
        </form.Field>
        <form.Field name="confirmation">
          {(field) => (
            <PasswordChangeField
              label="Confirm new password"
              value={field.state.value}
              onChange={field.handleChange}
              disabled={disabled}
            />
          )}
        </form.Field>
        {mismatch && <p role="status">Passwords do not match.</p>}
        <Button className="button button-primary" type="submit" isDisabled={disabled || !valid}>
          {pending ? 'Changing password...' : 'Change password'}
        </Button>
        <p className="settings-section-description">
          Forgot it? Stop the backend and run <code>bun run owner:reset-password</code> on its
          machine.
        </p>
      </fieldset>
    </Form>
  );
};
