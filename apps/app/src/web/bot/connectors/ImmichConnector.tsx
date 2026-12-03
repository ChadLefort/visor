import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import { ImmichIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import type { ConnectorForm } from './ConnectorSection';
import { HubConnector } from './HubConnector';
import type { HubDraft } from './HubConnector';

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
    description="A wall frame paired with Visor shows photos from an Immich album. Choose the album in Settings, Frame."
    url={saved.url}
    secretSet={saved.keySet}
    connection={saved.connection}
    problem={saved.status?.error}
    facts={saved.facts}
    placeholder="http://immich.local:2283"
    secretLabel="API key"
    secretDescription="Make one in Immich under Account settings, API keys, with the album.read, asset.read and asset.view permissions, and face.read so cropped photos keep the people in them. Visor keeps it in its database and never shows it again."
    value={value}
    onChange={onChange}
    disabled={disabled}
    form={form}
  />
);
