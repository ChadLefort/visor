import type { GoogleSettingsView } from '@visor/shared/integrations/google';
import { Button, TextArea } from '@visor/ui/controls/controls';
import { GoogleIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import type { GoogleDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';

const connection = ({ status }: GoogleSettingsView) => {
  if (!status) return { state: 'off', status: 'Not set up' } as const;

  if (!status.connected) return { state: 'error', status: "Can't sign in" } as const;

  return { state: 'on', status: `Signed in as ${status.account ?? 'the agent'}` } as const;
};

const facts = ({ status }: GoogleSettingsView) => {
  const services = new Set((status?.scopes ?? []).map((scope) => scope.split('.')[0]));

  return services.size ? [[...services].join(', ')] : [];
};

const placeholder = (saved: boolean, removing: boolean) => {
  if (removing) return 'Removed when you save.';

  return saved ? 'Saved. Paste a new export to replace it.' : '{"type": "authorized_user", …}';
};

type GoogleConnectorProps = {
  saved: GoogleSettingsView;
  value: GoogleDraft;
  onChange: (patch: Partial<GoogleDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const GoogleConnector: FC<GoogleConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <ConnectorSection
    form={form}
    name="Google"
    icon={<GoogleIcon size={20} colored />}
    {...connection(saved)}
    facts={facts(saved)}
    problem={saved.status?.error}
    description="The agent's own Google account: Visor reads and sends its email, keeps its calendar and works in its Drive, in chats without a project."
  >
    <TextField
      className="field field-mono connector-wide"
      value={value.credentials}
      onChange={(credentials) => onChange({ credentials })}
      isDisabled={disabled || value.remove}
      autoComplete="off"
      data-setting-field
    >
      <Label>Login</Label>
      <TextArea rows={4} placeholder={placeholder(saved.credentialsSet, value.remove)} />
      <Text slot="description">
        On any computer with gws, sign in as the agent with{' '}
        <code>gws auth login -s gmail,calendar,drive</code>, then paste what{' '}
        <code>gws auth export --unmasked</code> prints. Visor keeps it in its database and never
        shows it again.
      </Text>
    </TextField>
    {saved.credentialsSet && (
      <div className="bot-card-footer">
        <Button
          className="button button-quiet connector-remove"
          isDisabled={disabled}
          onPress={() => onChange({ credentials: '', remove: !value.remove })}
        >
          {value.remove ? 'Keep it' : 'Disconnect'}
        </Button>
      </div>
    )}
  </ConnectorSection>
);
