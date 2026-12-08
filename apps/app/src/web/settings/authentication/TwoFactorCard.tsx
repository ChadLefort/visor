import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CurrentPasswordSchema,
  TOTP_CODE_LENGTH,
  TwoFactorVerifyTotpSchema,
} from '@visor/shared/auth/auth';
import type { TwoFactorSetupResponse } from '@visor/shared/auth/auth';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { useCopy } from '@visor/ui/controls/useCopy';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft, submitDraft } from '@visor/ui/forms/form';
import { PasswordField } from '@visor/ui/forms/PasswordField';
import { Check, Copy, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Form, Label, Text, TextField } from 'react-aria-components';

import {
  disableTwoFactor,
  regenerateBackupCodes,
  startTwoFactorSetup,
  verifyTwoFactorTotp,
} from '~/web/auth/auth-client';
import { OwnerUsername } from '~/web/auth/OwnerUsername';
import { AUTHENTICATION_KEY } from '~/web/data/query-keys';
import { CopyCode } from '~/web/shared/CopyCode';

type TwoFactorCardProps = {
  passwordConfigured: boolean;
  enabled: boolean;
  connected?: boolean;
  onChanged?: () => Promise<unknown> | void;
};

type TwoFactorStep = 'idle' | 'setup-password' | 'verify' | 'regen-password';

const secretFromUri = (uri: string) => {
  try {
    return new URL(uri).searchParams.get('secret') ?? uri;
  } catch {
    return uri;
  }
};

const qrDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const checkCurrentPassword = ({ password }: { password: string }) =>
  CurrentPasswordSchema.safeParse(password).success ? undefined : 'Enter your current password.';

const checkTotpCode = ({ code }: { code: string }) =>
  TwoFactorVerifyTotpSchema.safeParse({ code }).success
    ? undefined
    : `Enter the ${TOTP_CODE_LENGTH}-digit code from your authenticator app.`;

type BackupCodesPanelProps = {
  codes: readonly string[];
  onDone: () => void;
};

const BackupCodesPanel: FC<BackupCodesPanelProps> = ({ codes, onDone }) => {
  const { copied, copy } = useCopy();

  return (
    <div className="two-factor-backup-panel">
      <div className="notice notice-warning" role="note">
        <TriangleAlert size={17} aria-hidden="true" />
        <div>
          Save these backup codes somewhere safe. Each code works once and they will not be shown
          again.
        </div>
      </div>
      <ul className="two-factor-codes" aria-label="Backup codes">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <div className="settings-actions">
        <Button className="button" onPress={() => copy(codes.join('\n'))}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? 'Copied all' : 'Copy all codes'}
        </Button>
        <Button className="button button-primary" onPress={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
};

type AuthenticatorSetupGuideProps = {
  setup: TwoFactorSetupResponse;
};

const AuthenticatorSetupGuide: FC<AuthenticatorSetupGuideProps> = ({ setup }) => (
  <div className="two-factor-qr-row">
    <img
      src={qrDataUrl(setup.qrSvg)}
      alt="Authenticator QR code"
      className="two-factor-qr"
      width={180}
      height={180}
    />
    <div className="two-factor-qr-details">
      <p className="settings-section-description">
        Scan this code with your authenticator app, or enter the setup key manually.
      </p>
      <CopyCode
        label="Setup key"
        code={secretFromUri(setup.totpURI)}
        description="Paste this secret if your app cannot scan QR codes."
      />
    </div>
  </div>
);

type SetupVerificationProps = {
  setup: TwoFactorSetupResponse;
  onCancel: () => void;
  onVerified: (codes: string[]) => void;
};

const SetupVerification: FC<SetupVerificationProps> = ({ setup, onCancel, onVerified }) => {
  const verify = useMutation({
    mutationFn: (code: string) => verifyTwoFactorTotp(code.trim()),
    onSuccess: () => onVerified(setup.backupCodes),
  });

  const form = useForm({
    ...draftForm({ code: '' }, checkTotpCode),
    onSubmit: async ({ value }) => {
      await verify.mutateAsync(value.code);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form className="two-factor-flow" onSubmit={onDraftSubmit(form)}>
      <AuthenticatorSetupGuide setup={setup} />
      <form.Field name="code">
        {(field) => (
          <TextField
            className="field field-mono"
            value={field.state.value}
            onChange={field.handleChange}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={TOTP_CODE_LENGTH}
            isRequired
            data-setting-field
          >
            <Label>Confirmation code</Label>
            <Input placeholder="000000" />
            <Text slot="description">
              Enter the {TOTP_CODE_LENGTH}-digit code shown in your authenticator app.
            </Text>
          </TextField>
        )}
      </form.Field>
      {Boolean(verify.error) && <ErrorNotice>{errorText(verify.error)}</ErrorNotice>}
      <div className="settings-actions">
        <Button
          className="button button-primary"
          type="submit"
          isDisabled={!canSubmit || verify.isPending}
        >
          {verify.isPending ? 'Verifying...' : 'Verify and enable'}
        </Button>
        <Button className="button button-quiet" onPress={onCancel} isDisabled={verify.isPending}>
          Cancel
        </Button>
      </div>
    </Form>
  );
};

type PasswordConfirmFormProps = {
  submitLabel: string;
  pendingLabel: string;
  onSubmitPassword: (password: string) => Promise<void>;
  onCancel: () => void;
};

const PasswordConfirmForm: FC<PasswordConfirmFormProps> = ({
  submitLabel,
  pendingLabel,
  onSubmitPassword,
  onCancel,
}) => {
  const client = useQueryClient();

  const confirm = useMutation({
    mutationFn: onSubmitPassword,
    onSuccess: () => client.invalidateQueries({ queryKey: AUTHENTICATION_KEY }),
  });

  const form = useForm({
    ...draftForm({ password: '' }, checkCurrentPassword),
    onSubmit: async ({ value }) => {
      await confirm.mutateAsync(value.password);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form className="two-factor-flow" onSubmit={onDraftSubmit(form)}>
      <OwnerUsername />
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={confirm.isPending}
            isRequired
          />
        )}
      </form.Field>
      {Boolean(confirm.error) && <ErrorNotice>{errorText(confirm.error)}</ErrorNotice>}
      <div className="settings-actions">
        <Button
          className="button button-primary"
          type="submit"
          isDisabled={!canSubmit || confirm.isPending}
        >
          {confirm.isPending ? pendingLabel : submitLabel}
        </Button>
        <Button className="button button-quiet" onPress={onCancel} isDisabled={confirm.isPending}>
          Cancel
        </Button>
      </div>
    </Form>
  );
};

type DisableTwoFactorDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  onDisabled: () => void;
};

const DisableTwoFactorDialog: FC<DisableTwoFactorDialogProps> = ({
  isOpen,
  onClose,
  onDisabled,
}) => {
  const client = useQueryClient();

  const disable = useMutation({
    mutationFn: disableTwoFactor,
    onSuccess: () => client.invalidateQueries({ queryKey: AUTHENTICATION_KEY }),
  });

  const form = useForm({
    ...draftForm({ password: '' }, checkCurrentPassword),
    onSubmit: async ({ value, formApi }) => {
      await disable.mutateAsync(value.password);
      resetDraft(formApi);
      onDisabled();
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  const close = () => {
    resetDraft(form);
    disable.reset();
    onClose();
  };

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Disable two-factor authentication"
      confirmLabel="Disable 2FA"
      pendingLabel="Disabling..."
      pending={disable.isPending}
      error={disable.error}
      confirmDisabled={!canSubmit}
      onConfirm={() => submitDraft(form)}
    >
      <p>Enter your current password to turn off two-factor authentication.</p>
      <OwnerUsername />
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={disable.isPending}
            isRequired
          />
        )}
      </form.Field>
    </ConfirmDialog>
  );
};

const useTwoFactorFlow = (enabled: boolean, onChanged?: () => Promise<unknown> | void) => {
  const [step, setStep] = useState<TwoFactorStep>('idle');
  const [setup, setSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [override, setOverride] = useState<{ source: boolean; value: boolean } | null>(null);
  const active = override && override.source === enabled ? override.value : enabled;

  const confirmPassword = async (password: string) => {
    if (step === 'setup-password') {
      setSetup(await startTwoFactorSetup(password));
      setStep('verify');

      return;
    }

    const response = await regenerateBackupCodes(password);

    setStep('idle');
    setBackupCodes(response.backupCodes);
  };

  const completeVerification = (codes: string[]) => {
    setOverride({ source: enabled, value: true });
    setSetup(null);
    setStep('idle');
    setBackupCodes(codes);
    void onChanged?.();
  };

  const completeDisable = () => {
    setOverride({ source: enabled, value: false });
    setDisableOpen(false);
    setBackupCodes(null);
    void onChanged?.();
  };

  const cancelFlow = () => {
    setSetup(null);
    setStep('idle');
  };

  return {
    active,
    step,
    setup,
    backupCodes,
    disableOpen,
    setStep,
    setDisableOpen,
    dismissBackupCodes: () => setBackupCodes(null),
    confirmPassword,
    completeVerification,
    completeDisable,
    cancelFlow,
  };
};

type TwoFactorIdleActionsProps = {
  active: boolean;
  connected: boolean;
  onStartSetup: () => void;
  onStartRegen: () => void;
  onRequestDisable: () => void;
};

const TwoFactorIdleActions: FC<TwoFactorIdleActionsProps> = ({
  active,
  connected,
  onStartSetup,
  onStartRegen,
  onRequestDisable,
}) => {
  if (active) {
    return (
      <div className="settings-actions">
        <Button className="button" isDisabled={!connected} onPress={onStartRegen}>
          Regenerate backup codes
        </Button>
        <Button className="button button-danger" isDisabled={!connected} onPress={onRequestDisable}>
          Disable 2FA
        </Button>
      </div>
    );
  }

  return (
    <div className="settings-actions">
      <Button className="button button-primary" isDisabled={!connected} onPress={onStartSetup}>
        Set up two-factor authentication
      </Button>
    </div>
  );
};

type TwoFactorBodyProps = {
  passwordConfigured: boolean;
  connected: boolean;
  flow: ReturnType<typeof useTwoFactorFlow>;
};

const TwoFactorBody: FC<TwoFactorBodyProps> = ({ passwordConfigured, connected, flow }) => {
  if (!passwordConfigured) {
    return (
      <p className="settings-section-description">
        Set a password first to unlock two-factor authentication.
      </p>
    );
  }

  if (flow.backupCodes) {
    return <BackupCodesPanel codes={flow.backupCodes} onDone={flow.dismissBackupCodes} />;
  }

  if (flow.step === 'setup-password' || flow.step === 'regen-password') {
    const isSetup = flow.step === 'setup-password';

    return (
      <PasswordConfirmForm
        key={flow.step}
        submitLabel={isSetup ? 'Continue' : 'Regenerate codes'}
        pendingLabel={isSetup ? 'Starting setup...' : 'Regenerating...'}
        onCancel={flow.cancelFlow}
        onSubmitPassword={flow.confirmPassword}
      />
    );
  }

  if (flow.step === 'verify' && flow.setup) {
    return (
      <SetupVerification
        setup={flow.setup}
        onCancel={flow.cancelFlow}
        onVerified={flow.completeVerification}
      />
    );
  }

  return (
    <TwoFactorIdleActions
      active={flow.active}
      connected={connected}
      onStartSetup={() => flow.setStep('setup-password')}
      onStartRegen={() => flow.setStep('regen-password')}
      onRequestDisable={() => flow.setDisableOpen(true)}
    />
  );
};

export const TwoFactorCard: FC<TwoFactorCardProps> = ({
  passwordConfigured,
  enabled,
  connected = true,
  onChanged,
}) => {
  const flow = useTwoFactorFlow(enabled, onChanged);

  return (
    <section
      className="settings-subsection auth-security-subsection"
      data-setting-id="account.twoFactor"
    >
      <h3>
        <span className="auth-legend-row">
          <span>Two-factor authentication</span>
          {flow.active && (
            <span className="badge badge-accent">
              <ShieldCheck size={13} aria-hidden="true" />
              Enabled
            </span>
          )}
        </span>
      </h3>
      <p className="settings-section-description">
        Require a {TOTP_CODE_LENGTH}-digit authenticator app code after entering your password.
      </p>
      <TwoFactorBody passwordConfigured={passwordConfigured} connected={connected} flow={flow} />
      <DisableTwoFactorDialog
        isOpen={flow.disableOpen}
        onClose={() => flow.setDisableOpen(false)}
        onDisabled={flow.completeDisable}
      />
    </section>
  );
};
