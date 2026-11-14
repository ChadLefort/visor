import { useForm, useSelector } from '@tanstack/react-form';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@visor/shared/auth';
import type { AuthenticationMetadata } from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/form';
import type { FC } from 'react';
import { FieldError, Form, Label, Text, TextField } from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';

import { TextBones } from '../SettingsBones';
import { isNewOwnerPassword } from './authentication';

type PasswordSetupProps = {
  metadata: AuthenticationMetadata | null;
  /** While the sign-in details are read, when whether it can be set yet is a bone. */
  reading?: boolean;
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
      isNewOwnerPassword(password) ? undefined : 'Enter 12 to 128 characters.',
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
      <form.Field name="password">
        {(field) => (
          <TextField
            className="field"
            type="password"
            autoComplete="new-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={disabled}
            isRequired
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            data-setting-field
          >
            <Label>New password</Label>
            <PasswordInput isDisabled={disabled} />
            <Text slot="description">12 to 128 characters.</Text>
            <FieldError />
          </TextField>
        )}
      </form.Field>
      <Button className="button button-primary" type="submit" isDisabled={disabled || !canSubmit}>
        {pending ? 'Setting password...' : 'Set password'}
      </Button>
    </>
  );
};
