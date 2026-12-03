import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation } from '@tanstack/react-query';
import {
  BACKUP_CODE_MAX_LENGTH,
  TOTP_CODE_LENGTH,
  TRUST_DEVICE_DAYS,
  TwoFactorVerifyBackupSchema,
  TwoFactorVerifyTotpSchema,
} from '@visor/shared/auth/auth';
import type { Session, TwoFactorChallenge, TwoFactorMethod } from '@visor/shared/auth/auth';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { ArrowLeft, ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField, Form, Label, Text, TextField } from 'react-aria-components';

import { verifyTwoFactorBackupCode, verifyTwoFactorTotp } from './auth-client';

type TwoFactorDraft = { code: string; trustDevice: boolean };

type TwoFactorStepProps = {
  challenge: TwoFactorChallenge;
  onVerified: (session: Session) => void;
  onBack: () => void;
};

const codeProblem = (mode: TwoFactorMethod, { code, trustDevice }: TwoFactorDraft) => {
  const schema = mode === 'totp' ? TwoFactorVerifyTotpSchema : TwoFactorVerifyBackupSchema;

  if (schema.safeParse({ code, trustDevice }).success) return undefined;

  return mode === 'totp'
    ? `Enter the ${TOTP_CODE_LENGTH}-digit authenticator code.`
    : 'Enter one of your saved backup codes.';
};

type TwoFactorActionsProps = {
  mode: TwoFactorMethod;
  canUseBackup: boolean;
  pending: boolean;
  onToggleMode: () => void;
  onBack: () => void;
};

const TwoFactorActions: FC<TwoFactorActionsProps> = ({
  mode,
  canUseBackup,
  pending,
  onToggleMode,
  onBack,
}) => (
  <div className="login-secondary-actions">
    {canUseBackup && (
      <Button className="button button-quiet" onPress={onToggleMode} isDisabled={pending}>
        {mode === 'totp' ? 'Use a backup code' : 'Use an authenticator code'}
      </Button>
    )}
    <Button className="button button-quiet" onPress={onBack} isDisabled={pending}>
      <ArrowLeft size={16} aria-hidden="true" />
      Back to sign in
    </Button>
  </div>
);

const useTwoFactorForm = (onVerified: (session: Session) => void) => {
  const [mode, setMode] = useState<TwoFactorMethod>('totp');

  const verify = useMutation({
    mutationFn: ({ code, trustDevice }: TwoFactorDraft) =>
      mode === 'totp'
        ? verifyTwoFactorTotp(code.trim(), trustDevice)
        : verifyTwoFactorBackupCode(code.trim(), trustDevice),
    onSuccess: onVerified,
  });

  const form = useForm({
    ...draftForm<TwoFactorDraft>({ code: '', trustDevice: true }, (draft) =>
      codeProblem(mode, draft),
    ),
    onSubmit: async ({ value }) => {
      await verify.mutateAsync(value);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  const toggleMode = () => {
    const next: TwoFactorMethod = mode === 'totp' ? 'backup-code' : 'totp';
    const trustDevice = form.state.values.trustDevice;

    setMode(next);
    verify.reset();
    resetDraft(form, { code: '', trustDevice });
  };

  return { mode, verify, form, canSubmit, toggleMode };
};

const CODE_FIELD: Record<
  TwoFactorMethod,
  {
    autoComplete: 'one-time-code' | 'off';
    inputMode: 'numeric' | 'text';
    maxLength: number;
    label: string;
    placeholder: string;
    description: string;
  }
> = {
  totp: {
    autoComplete: 'one-time-code',
    inputMode: 'numeric',
    maxLength: TOTP_CODE_LENGTH,
    label: 'Authenticator code',
    placeholder: '000000',
    description: `Enter the ${TOTP_CODE_LENGTH}-digit code from your authenticator app.`,
  },
  'backup-code': {
    autoComplete: 'off',
    inputMode: 'text',
    maxLength: BACKUP_CODE_MAX_LENGTH,
    label: 'Backup code',
    placeholder: 'XXXX-XXXX',
    description: 'Enter one of your saved recovery backup codes.',
  },
};

type TwoFactorCodeFieldProps = {
  mode: TwoFactorMethod;
  value: string;
  onChange: (value: string) => void;
};

const TwoFactorCodeField: FC<TwoFactorCodeFieldProps> = ({ mode, value, onChange }) => {
  const copy = CODE_FIELD[mode];

  return (
    <TextField
      className="field field-mono"
      name="code"
      value={value}
      onChange={onChange}
      autoFocus
      isRequired
      autoComplete={copy.autoComplete}
      inputMode={copy.inputMode}
      maxLength={copy.maxLength}
    >
      <Label>{copy.label}</Label>
      <Input placeholder={copy.placeholder} />
      <Text slot="description">{copy.description}</Text>
    </TextField>
  );
};

export const TwoFactorStep: FC<TwoFactorStepProps> = ({ challenge, onVerified, onBack }) => {
  const canUseBackup = challenge.twoFactorMethods.includes('backup-code');
  const { mode, verify, form, canSubmit, toggleMode } = useTwoFactorForm(onVerified);

  return (
    <Form className="login-card" onSubmit={onDraftSubmit(form)}>
      <header className="login-header">
        <ShieldCheck size={24} aria-hidden="true" />
        <h1>Two-factor verification</h1>
      </header>
      <form.Field name="code">
        {(field) => (
          <TwoFactorCodeField mode={mode} value={field.state.value} onChange={field.handleChange} />
        )}
      </form.Field>
      <form.Field name="trustDevice">
        {(field) => (
          <CheckboxField isSelected={field.state.value} onChange={field.handleChange}>
            <CheckboxButton className="settings-checkbox">
              <span className="settings-check-indicator" aria-hidden="true">
                <Check size={14} aria-hidden="true" />
              </span>
              Trust this browser for {TRUST_DEVICE_DAYS} days
            </CheckboxButton>
          </CheckboxField>
        )}
      </form.Field>
      {verify.error && <ErrorNotice>{errorText(verify.error)}</ErrorNotice>}
      <Button
        type="submit"
        className="button button-primary"
        isDisabled={!canSubmit || verify.isPending}
      >
        {verify.isPending ? 'Verifying...' : 'Verify'}
        <ArrowRight size={19} aria-hidden="true" />
      </Button>
      <TwoFactorActions
        mode={mode}
        canUseBackup={canUseBackup}
        pending={verify.isPending}
        onToggleMode={toggleMode}
        onBack={onBack}
      />
    </Form>
  );
};
