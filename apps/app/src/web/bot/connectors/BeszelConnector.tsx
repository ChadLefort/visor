import { Link } from '@tanstack/react-router';
import type { BeszelSettingsView } from '@visor/shared/integrations/beszel';
import { BeszelIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import type { ConnectorForm } from './ConnectorSection';
import { HubConnector } from './HubConnector';
import type { HubDraft } from './HubConnector';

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
        Visor reads your servers&apos; systems, stats and containers from Beszel every minute for{' '}
        <Link to="/servers">Servers</Link>, the wall frame and Needs you. The token stays on
        Visor&apos;s server.
      </>
    }
    url={saved.url}
    secretSet={saved.tokenSet}
    connection={saved.connection}
    problem={saved.status?.error}
    facts={facts(saved)}
    placeholder="https://beszel.example.com"
    secretLabel="API token"
    secretDescription="Make one in Beszel's PocketBase admin, at /_/ on the hub: open Users, a read-only user who can see every system you want here, and choose Impersonate with a long duration. It stops working when it expires or the user's password changes."
    value={value}
    onChange={onChange}
    disabled={disabled}
    form={form}
  />
);
