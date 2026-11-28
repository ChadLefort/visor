import { useForm, useSelector } from '@tanstack/react-form';
import {
  CurrentPasswordSchema,
  PASSWORD_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/form';
import { PasswordField } from '@visor/ui/PasswordField';
import type { FC } from 'react';
import { Form } from 'react-aria-components';

import { isNewOwnerPassword } from './authentication';

type PasswordChangeProps = {
  disallow?: readonly string[];
  disabled: boolean;
  pending: boolean;
  connected: boolean;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};

type PasswordDraft = { current: string; password: string; confirmation: string };

const passwordProblem = ({ current, password, confirmation }: PasswordDraft) => {
  if (!CurrentPasswordSchema.safeParse(current).success) return 'Enter your current password.';

  if (!isNewOwnerPassword(password)) return `Enter ${PASSWORD_LENGTH}.`;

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

export const PasswordChange: FC<PasswordChangeProps> = (props) => {
  const { disallow, disabled, pending, connected } = props;
  const { form, valid, mismatch } = usePasswordForm(props);

  return (
    <Form method="post" onSubmit={onDraftSubmit(form)}>
      <fieldset
        className="settings-section authentication-group"
        data-setting-id="account.password"
      >
        <legend>Change password</legend>
        <p className="settings-section-description">
          Signs out your other sessions and forgets browsers trusted to skip two-factor codes.
          Passkeys and single sign-on stay, so remove any you do not recognize.
        </p>
        {!connected && <p>Password changes are unavailable.</p>}
        <form.Field name="current">
          {(field) => (
            <PasswordField
              label="Current password"
              autoComplete="current-password"
              value={field.state.value}
              onChange={field.handleChange}
              isDisabled={disabled}
              isRequired
              maxLength={PASSWORD_MAX_LENGTH}
            />
          )}
        </form.Field>
        <form.Field name="password">
          {(field) => (
            <PasswordField
              label="New password"
              description={`${PASSWORD_LENGTH}.`}
              autoComplete="new-password"
              showStrength
              disallow={disallow}
              value={field.state.value}
              onChange={field.handleChange}
              isDisabled={disabled}
              isRequired
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
            />
          )}
        </form.Field>
        <form.Field name="confirmation">
          {(field) => (
            <PasswordField
              label="Confirm new password"
              autoComplete="new-password"
              value={field.state.value}
              onChange={field.handleChange}
              isDisabled={disabled}
              isRequired
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
            />
          )}
        </form.Field>
        {mismatch && <p role="status">Passwords do not match.</p>}
        <Button className="button button-primary" type="submit" isDisabled={disabled || !valid}>
          {pending ? 'Changing password...' : 'Change password'}
        </Button>
        <p className="settings-section-description">
          Forgot it? Stop the backend with <code>visor durable stop</code> and run{' '}
          <code>visor auth reset-password</code> (or <code>bun run owner:reset-password</code>) on
          its machine.
        </p>
      </fieldset>
    </Form>
  );
};
