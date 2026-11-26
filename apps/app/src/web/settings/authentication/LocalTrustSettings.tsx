import type { AuthenticationMetadata } from '@visor/shared/auth';
import { Button } from '@visor/ui/controls';
import { TriangleAlert } from 'lucide-react';
import { type FC, useState } from 'react';
import { Checkbox, Form } from 'react-aria-components';

import { TextBones } from '../SettingsBones';
import '../assets/checkbox.css';

type LocalTrustSettingsProps = {
  metadata: AuthenticationMetadata | null;
  /** While the sign-in details are read, when the warning they may bring is a bone. */
  reading?: boolean;
  disabled: boolean;
  pending: boolean;
  connected: boolean;
  onRevokeLocalTrust: (confirmed: boolean) => Promise<void>;
};

const ACCESS_WARNING =
  'No password is set. Set one first or keep the owner recovery command available, or you may lose access.';

type LocalTrustNoticesProps = {
  metadata: AuthenticationMetadata | null;
  reading: boolean;
  connected: boolean;
};

const LocalTrustNotices: FC<LocalTrustNoticesProps> = ({ metadata, reading, connected }) => (
  <>
    {metadata?.passwordConfigured === false && (
      <div className="notice notice-warning" role="note">
        <TriangleAlert size={17} aria-hidden="true" />
        <div>{ACCESS_WARNING}</div>
      </div>
    )}
    {reading && (
      <div className="notice notice-warning">
        <TriangleAlert size={17} aria-hidden="true" />
        <div>
          <TextBones text={ACCESS_WARNING} />
        </div>
      </div>
    )}
    {!metadata && !reading && <p>Sign-in details are unavailable. Refresh before changing them.</p>}
    {!connected && <p>Device sign-in controls are unavailable.</p>}
  </>
);

export const LocalTrustSettings: FC<LocalTrustSettingsProps> = ({
  metadata,
  reading = false,
  disabled,
  pending,
  connected,
  onRevokeLocalTrust,
}) => {
  const [confirmed, setConfirmed] = useState(false);

  return (
    <Form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled || !confirmed) return;

        setConfirmed(false);
        void onRevokeLocalTrust(true);
      }}
    >
      <fieldset
        className="settings-section authentication-group authentication-danger"
        data-setting-id="account.localTrust"
      >
        <legend>Device sign-in</legend>
        <p className="settings-section-description">
          Signs out this device&apos;s app. Password sessions and running tasks carry on.
        </p>
        <LocalTrustNotices metadata={metadata} reading={reading} connected={connected} />
        <div className="settings-action-row">
          <Checkbox
            className="settings-checkbox"
            isSelected={confirmed}
            onChange={setConfirmed}
            isDisabled={disabled}
          >
            <span className="settings-check-indicator" aria-hidden="true">
              ✓
            </span>
            I understand local app sessions will be signed out.
          </Checkbox>
          <Button
            className="button button-danger"
            type="submit"
            isDisabled={disabled || !confirmed}
          >
            {pending ? 'Turning off...' : 'Turn off device sign-in'}
          </Button>
        </div>
      </fieldset>
    </Form>
  );
};
