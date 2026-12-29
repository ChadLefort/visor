import { useForm, useSelector } from '@tanstack/react-form';
import { PASSWORD_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth/auth';
import { newPasswordProblem } from '@visor/shared/auth/owner-password';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import type { FC } from 'react';
import { Button, Form } from 'react-aria-components';

import { OwnerUsername } from '~/web/auth/OwnerUsername';

import { TextBones } from '../SettingsBones';

type PasswordSetupProps = {
  metadata: AuthenticationMetadata | null;
  reading?: boolean;
  disallow?: readonly string[];
  disabled: boolean;
  pending: boolean;
  onSetPassword: (password: string) => Promise<void>;
};

const usePasswordSetupForm = ({
  disabled,
  onSetPassword,
}: Pick<PasswordSetupProps, 'disabled' | 'onSetPassword'>) =>
  useForm({
    ...draftForm({ password: '' }, ({ password }) => newPasswordProblem(password)),
    onSubmit: ({ value, formApi }) => {
      if (disabled) return;

      resetDraft(formApi);
      void onSetPassword(value.password);
    },
  });

export const PasswordSetup: FC<PasswordSetupProps> = ({
  metadata,
  reading = false,
  disallow,
  disabled,
  pending,
  onSetPassword,
}) => {
  const form = usePasswordSetupForm({ disabled, onSetPassword });
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form method="post" onSubmit={onDraftSubmit(form)}>
      <fieldset className="settings-section authentication-group">
        <legend>Password</legend>
        {disabled && !pending && metadata && (
          <p className="settings-section-description">
            Open Settings from a verified local app launch to set the first password.
          </p>
        )}
        {reading && (
          <p className="settings-section-description">
            <TextBones text="Open Settings from a verified local app launch to set the first password." />
          </p>
        )}
        <OwnerUsername />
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
        <Button className="button button-primary" type="submit" isDisabled={disabled || !canSubmit}>
          {pending ? 'Setting password...' : 'Set password'}
        </Button>
      </fieldset>
    </Form>
  );
};
