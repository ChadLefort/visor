import { useMutation } from '@tanstack/react-query';
import type { Session, TwoFactorChallenge } from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ArrowLeft, ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox, Form, Label, Text, TextField } from 'react-aria-components';

import { verifyTwoFactorBackupCode, verifyTwoFactorTotp } from './auth-client';

type TwoFactorStepProps = {
  challenge: TwoFactorChallenge;
  onVerified: (session: Session) => void;
  onBack: () => void;
};

type TwoFactorActionsProps = {
  mode: 'totp' | 'backup-code';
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

export const TwoFactorStep: FC<TwoFactorStepProps> = ({ challenge, onVerified, onBack }) => {
  const [mode, setMode] = useState<'totp' | 'backup-code'>('totp');
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(true);
  const canUseBackup = challenge.twoFactorMethods.includes('backup-code');

  const verify = useMutation({
    mutationFn: () =>
      mode === 'totp'
        ? verifyTwoFactorTotp(code.trim(), trustDevice)
        : verifyTwoFactorBackupCode(code.trim(), trustDevice),
    onSuccess: onVerified,
  });

  const normalized = code.trim();

  const canSubmit =
    !verify.isPending && (mode === 'totp' ? /^\d{6}$/.test(normalized) : normalized.length >= 6);

  return (
    <Form
      className="login-card"
      onSubmit={(event) => {
        event.preventDefault();

        if (canSubmit) verify.mutate();
      }}
    >
      <header className="login-header">
        <ShieldCheck size={24} aria-hidden="true" />
        <h1>Two-factor verification</h1>
      </header>
      <TextField
        className="field field-mono"
        name="code"
        value={code}
        onChange={setCode}
        autoFocus
        isRequired
        autoComplete={mode === 'totp' ? 'one-time-code' : 'off'}
        inputMode={mode === 'totp' ? 'numeric' : 'text'}
        maxLength={mode === 'totp' ? 6 : 64}
      >
        <Label>{mode === 'totp' ? 'Authenticator code' : 'Backup code'}</Label>
        <Input noPasswordManager placeholder={mode === 'totp' ? '000000' : 'XXXX-XXXX'} />
        <Text slot="description">
          {mode === 'totp'
            ? 'Enter the 6-digit code from your authenticator app.'
            : 'Enter one of your saved recovery backup codes.'}
        </Text>
      </TextField>
      <Checkbox className="settings-checkbox" isSelected={trustDevice} onChange={setTrustDevice}>
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} aria-hidden="true" />
        </span>
        Trust this browser for 30 days
      </Checkbox>
      {verify.error && <ErrorNotice>{errorText(verify.error)}</ErrorNotice>}
      <Button type="submit" className="button button-primary" isDisabled={!canSubmit}>
        {verify.isPending ? 'Verifying...' : 'Verify'}
        <ArrowRight size={19} aria-hidden="true" />
      </Button>
      <TwoFactorActions
        mode={mode}
        canUseBackup={canUseBackup}
        pending={verify.isPending}
        onToggleMode={() => {
          setMode((current) => (current === 'totp' ? 'backup-code' : 'totp'));
          setCode('');
          verify.reset();
        }}
        onBack={onBack}
      />
    </Form>
  );
};
