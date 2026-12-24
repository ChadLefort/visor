import { Link } from '@tanstack/react-router';
import type { BeszelSettingsView } from '@visor/shared/integrations/beszel';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import { BeszelIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import type { ConnectorForm } from './ConnectorSection';
import { HubConnector } from './HubConnector';
import type { HubDraft } from './HubConnector';

const { about, fields } = CONNECTOR_WORDS.beszel;
const [before, after] = about.split('{servers}');

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

// How many systems it sees, and until when, since Beszel's tokens can't be renewed.
const facts = ({ status, expiresAt }: BeszelSettingsView) => [
  ...(status?.systems === undefined
    ? []
    : [`${status.systems} ${status.systems === 1 ? 'system' : 'systems'}`]),
  ...(expiresAt ? [`Token good until ${day.format(new Date(expiresAt))}`] : []),
];

type BeszelConnectorProps = {
  saved: BeszelSettingsView;
  value: HubDraft;
  onChange: (patch: Partial<HubDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const BeszelConnector: FC<BeszelConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <HubConnector
    name="Beszel"
    icon={<BeszelIcon size={20} colored />}
    description={
      <>
        {before}
        <Link to="/servers">Servers</Link>
        {after}
      </>
    }
    url={saved.url}
    secretSet={saved.tokenSet}
    connection={saved.connection}
    problem={saved.status?.error}
    facts={facts(saved)}
    words={{ url: fields.url, secret: fields.token }}
    value={value}
    onChange={onChange}
    disabled={disabled}
    form={form}
  />
);
