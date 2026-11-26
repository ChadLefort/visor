import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CurrentPasswordSchema,
  TOTP_CODE_LENGTH,
  type TwoFactorSetupResponse,
  TwoFactorVerifyTotpSchema,
} from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftForm, onDraftSubmit, resetDraft, submitDraft } from '@visor/ui/form';
import { PasswordField } from '@visor/ui/PasswordField';
import { useCopy } from '@visor/ui/useCopy';
import { Check, Copy, ShieldCheck, TriangleAlert } from 'lucide-react';
import { type FC, useState } from 'react';
import { Form, Label, Text, TextField } from 'react-aria-components';

import {
  disableTwoFactor,
  regenerateBackupCodes,
  startTwoFactorSetup,
  verifyTwoFactorTotp,
} from '@/web/auth/auth-client';
import { CopyCode } from '@/web/shared/CopyCode';

const AUTHENTICATION_KEY = ['authentication'] as const;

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

type SetupVerificationProps = {
  setup: TwoFactorSetupResponse;
  onCancel: () => void;
  onVerified: (codes: string[]) => void;
};

const SetupVerification: FC<SetupVerificationProps> = ({ setup, onCancel, onVerified }) => {
  const manualSecret = secretFromUri(setup.totpURI);

  const verify = useMutation({
    mutationFn: (code: string) => verifyTwoFactorTotp(code.trim()),
    onSuccess: () => onVerified(setup.backupCodes),
  });

  const form = useForm({
    ...draftForm({ code: '' }, ({ code }) =>
      TwoFactorVerifyTotpSchema.safeParse({ code }).success
        ? undefined
        : `Enter the ${TOTP_CODE_LENGTH}-digit code from your authenticator app.`,
    ),
    onSubmit: async ({ value }) => {
      await verify.mutateAsync(value.code);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return (
    <Form className="two-factor-flow" onSubmit={onDraftSubmit(form)}>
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
            code={manualSecret}
            description="Paste this secret if your app cannot scan QR codes."
          />
        </div>
      </div>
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
      <form.Field name="password">
        {(field) => (
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={confirm.isPending}
            isRequired
            data-setting-field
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

type TwoFactorBodyProps = {
  passwordConfigured: boolean;
  active: boolean;
  connected: boolean;
  step: TwoFactorStep;
  setup: TwoFactorSetupResponse | null;
  backupCodes: string[] | null;
  onStep: (next: TwoFactorStep) => void;
  onSetup: (next: TwoFactorSetupResponse | null) => void;
  onBackupCodes: (codes: string[] | null) => void;
  onEnabled: (codes: string[]) => void;
  onRequestDisable: () => void;
};

const TwoFactorBody: FC<TwoFactorBodyProps> = ({
  passwordConfigured,
  active,
  connected,
  step,
  setup,
  backupCodes,
  onStep,
  onSetup,
  onBackupCodes,
  onEnabled,
  onRequestDisable,
}) => {
  if (!passwordConfigured) {
    return (
      <p className="settings-section-description">
        Set a password first to unlock two-factor authentication.
      </p>
    );
  }

  if (backupCodes)
    return <BackupCodesPanel codes={backupCodes} onDone={() => onBackupCodes(null)} />;

  if (step === 'setup-password' || step === 'regen-password') {
    const isSetup = step === 'setup-password';

    return (
      <PasswordConfirmForm
        key={step}
        submitLabel={isSetup ? 'Continue' : 'Regenerate codes'}
        pendingLabel={isSetup ? 'Starting setup...' : 'Regenerating...'}
        onCancel={() => onStep('idle')}
        onSubmitPassword={async (password) => {
          if (isSetup) {
            onSetup(await startTwoFactorSetup(password));
            onStep('verify');

            return;
          }

          const response = await regenerateBackupCodes(password);

          onStep('idle');
          onBackupCodes(response.backupCodes);
        }}
      />
    );
  }

  if (step === 'verify' && setup) {
    return (
      <SetupVerification
        setup={setup}
        onCancel={() => {
          onSetup(null);
          onStep('idle');
        }}
        onVerified={onEnabled}
      />
    );
  }

  if (active) {
    return (
      <div className="settings-actions">
        <Button className="button" isDisabled={!connected} onPress={() => onStep('regen-password')}>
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
      <Button
        className="button button-primary"
        isDisabled={!connected}
        onPress={() => onStep('setup-password')}
      >
        Set up two-factor authentication
      </Button>
    </div>
  );
};

export const TwoFactorCard: FC<TwoFactorCardProps> = ({
  passwordConfigured,
  enabled,
  connected = true,
  onChanged,
}) => {
  const [step, setStep] = useState<TwoFactorStep>('idle');
  const [setup, setSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [override, setOverride] = useState<{ source: boolean; value: boolean } | null>(null);
  const active = override && override.source === enabled ? override.value : enabled;

  return (
    <fieldset className="settings-section authentication-group" data-setting-id="account.twoFactor">
      <legend>
        <span className="auth-legend-row">
          <span>Two-factor authentication</span>
          {active && (
            <span className="badge badge-accent">
              <ShieldCheck size={13} aria-hidden="true" />
              Enabled
            </span>
          )}
        </span>
      </legend>
      <p className="settings-section-description">
        Require a {TOTP_CODE_LENGTH}-digit authenticator app code after entering your password.
      </p>
      <TwoFactorBody
        passwordConfigured={passwordConfigured}
        active={active}
        connected={connected}
        step={step}
        setup={setup}
        backupCodes={backupCodes}
        onStep={setStep}
        onSetup={setSetup}
        onBackupCodes={setBackupCodes}
        onEnabled={(codes) => {
          setOverride({ source: enabled, value: true });
          setSetup(null);
          setStep('idle');
          setBackupCodes(codes);
          void onChanged?.();
        }}
        onRequestDisable={() => setDisableOpen(true)}
      />
      <DisableTwoFactorDialog
        isOpen={disableOpen}
        onClose={() => setDisableOpen(false)}
        onDisabled={() => {
          setOverride({ source: enabled, value: false });
          setDisableOpen(false);
          setBackupCodes(null);
          void onChanged?.();
        }}
      />
    </fieldset>
  );
};
