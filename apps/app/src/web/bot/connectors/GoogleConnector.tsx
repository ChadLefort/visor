import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { GoogleSettingsView } from '@visor/shared/integrations/google';
import { GoogleIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';
import { Button, Label, Text, TextArea, TextField } from 'react-aria-components';

import type { GoogleDraft } from './connectors-draft';
import { ConnectorSection } from './ConnectorSection';
import type { ConnectorForm } from './ConnectorSection';

const { about, fields } = CONNECTOR_WORDS.google;
const [signIn, login, paste, exported, kept] = fields.credentials.note.split('`');

const placeholder = (saved: boolean, removing: boolean) => {
  if (removing) return 'Removed when you save.';

  return saved ? 'Saved. Paste a new export to replace it.' : fields.credentials.prompt;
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
    state={saved.connection.state}
    status={saved.connection.text}
    facts={saved.facts}
    problem={saved.status?.error}
    description={about}
  >
    <TextField
      className="field field-mono connector-wide"
      value={value.credentials}
      onChange={(credentials) => onChange({ credentials })}
      isDisabled={disabled || value.remove}
      autoComplete="off"
    >
      <Label>{fields.credentials.title}</Label>
      <TextArea rows={4} placeholder={placeholder(saved.credentialsSet, value.remove)} />
      <Text slot="description">
        {signIn}
        <code>{login}</code>
        {paste}
        <code>{exported}</code>
        {kept}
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
