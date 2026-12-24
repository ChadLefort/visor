import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import { ImmichIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import type { ConnectorForm } from './ConnectorSection';
import { HubConnector } from './HubConnector';
import type { HubDraft } from './HubConnector';

const { about, fields } = CONNECTOR_WORDS.immich;

type ImmichConnectorProps = {
  saved: ImmichSettingsView;
  value: HubDraft;
  onChange: (patch: Partial<HubDraft>) => void;
  disabled: boolean;
  form: ConnectorForm;
};

export const ImmichConnector: FC<ImmichConnectorProps> = ({
  saved,
  value,
  onChange,
  disabled,
  form,
}) => (
  <HubConnector
    name="Immich"
    icon={<ImmichIcon size={20} colored />}
    description={about}
    url={saved.url}
    secretSet={saved.keySet}
    connection={saved.connection}
    problem={saved.status?.error}
    facts={saved.facts}
    words={{ url: fields.url, secret: fields.key }}
    value={value}
    onChange={onChange}
    disabled={disabled}
    form={form}
  />
);
