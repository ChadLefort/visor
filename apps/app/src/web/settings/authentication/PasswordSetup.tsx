import { useForm, useSelector } from '@tanstack/react-form';
import { PASSWORD_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth/auth';
import { Button } from '@visor/ui/controls/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import type { FC } from 'react';
import { Form } from 'react-aria-components';

import { OwnerUsername } from '~/web/auth/OwnerUsername';

import { TextBones } from '../SettingsBones';
import { isNewOwnerPassword } from './authentication';

type PasswordSetupProps = {
  metadata: AuthenticationMetadata | null;
  reading?: boolean;
  disallow?: readonly string[];
  disabled: boolean;
  pending: boolean;
  connected: boolean;
  onSetPassword: (password: string) => Promise<void>;
};

const usePasswordSetupForm = ({
  disabled,
  onSetPassword,
}: Pick<PasswordSetupProps, 'disabled' | 'onSetPassword'>) =>
  useForm({
    ...draftForm({ password: '' }, ({ password }) =>
      isNewOwnerPassword(password) ? undefined : `Enter ${PASSWORD_LENGTH}.`,
    ),
    onSubmit: ({ value, formApi }) => {
      if (disabled) return;

      resetDraft(formApi);
      void onSetPassword(value.password);
    },
  });

type PasswordSetupForm = ReturnType<typeof usePasswordSetupForm>;

export const PasswordSetup: FC<PasswordSetupProps> = ({
  metadata,
  reading = false,
  disallow,
  disabled,
  pending,
  connected,
  onSetPassword,
}) => {
  const form = usePasswordSetupForm({ disabled, onSetPassword });

  return (
    <Form method="post" onSubmit={onDraftSubmit(form)}>
      <fieldset className="settings-section authentication-group">
        <legend>Password</legend>
        <p className="settings-section-description">For signing in from other devices.</p>
        {metadata?.passwordConfigured === true ? (
          <p>A password is already set. It cannot be replaced here.</p>
        ) : (
          <NewPasswordFields
            metadata={metadata}
            reading={reading}
            disallow={disallow}
            disabled={disabled}
            pending={pending}
            connected={connected}
            form={form}
          />
        )}
      </fieldset>
    </Form>
  );
};

type NewPasswordFieldsProps = Omit<PasswordSetupProps, 'onSetPassword'> & {
  form: PasswordSetupForm;
};

const NewPasswordFields: FC<NewPasswordFieldsProps> = ({
  metadata,
  reading = false,
  disallow,
  disabled,
  pending,
  connected,
  form,
}) => {
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <>
      {disabled && connected && !pending && metadata && (
        <p className="settings-section-description">
          Open Settings from a verified local app launch to set the first password.
        </p>
      )}
      {reading && (
        <p className="settings-section-description">
          <TextBones text="Open Settings from a verified local app launch to set the first password." />
        </p>
      )}
      {!connected && <p>Password setup is unavailable.</p>}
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
    </>
  );
};
