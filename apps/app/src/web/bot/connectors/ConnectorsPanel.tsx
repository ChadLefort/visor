import type { BeszelSettingsView } from '@visor/shared/integrations/beszel';
import type { DiscordSettingsView } from '@visor/shared/integrations/discord';
import type { GoogleSettingsView } from '@visor/shared/integrations/google';
import type { HomeAssistantSettingsView } from '@visor/shared/integrations/home-assistant';
import type { HomepageSettingsView } from '@visor/shared/integrations/homepage';
import type { ImmichSettingsView } from '@visor/shared/integrations/immich';
import type { VaultSettingsView } from '@visor/shared/integrations/vault';
import { errorText } from '@visor/ui/api';
import {
  BeszelIcon,
  DiscordIcon,
  GoogleIcon,
  HomeAssistantIcon,
  HomepageIcon,
  ImmichIcon,
  VaultwardenIcon,
} from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';
import { Form } from 'react-aria-components';

import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';

import { BeszelConnector } from './BeszelConnector';
import { useConnectorsDraft, useDiscord } from './connectors-draft';
import { DiscordConnector } from './DiscordConnector';
import { useGoogle } from './google-hooks';
import { GoogleConnector } from './GoogleConnector';
import { useHomeAssistant } from './home-assistant-hooks';
import { HomeAssistantConnector } from './HomeAssistantConnector';
import { useHomepage } from './homepage-hooks';
import { HomepageConnector } from './HomepageConnector';
import { useHub } from './hub-hooks';
import { ImmichConnector } from './ImmichConnector';
import { useVault } from './vault-hooks';
import { VaultConnector } from './VaultConnector';

type ConnectorsFormProps = {
  beszel: BeszelSettingsView;
  discord: DiscordSettingsView;
  home: HomeAssistantSettingsView;
  vault: VaultSettingsView;
  google: GoogleSettingsView;
  homepage: HomepageSettingsView;
  immich: ImmichSettingsView;
};

const ConnectorsForm: FC<ConnectorsFormProps> = ({
  beszel,
  discord,
  home,
  vault,
  google,
  homepage,
  immich,
}) => {
  const draft = useConnectorsDraft({ beszel, discord, home, vault, google, immich });
  const showBar = draft.dirty || draft.saving || draft.saved || Boolean(draft.error);

  return (
    <Form className="connectors" onSubmit={draft.submit}>
      <BeszelConnector
        saved={beszel}
        value={draft.value.beszel}
        onChange={draft.changeBeszel}
        disabled={draft.saving}
      />
      <DiscordConnector
        saved={discord}
        value={draft.value.discord}
        onChange={draft.changeDiscord}
        disabled={draft.saving}
      />
      <GoogleConnector
        saved={google}
        value={draft.value.google}
        onChange={draft.changeGoogle}
        disabled={draft.saving}
      />
      <HomeAssistantConnector
        saved={home}
        value={draft.value.home}
        onChange={draft.changeHome}
        disabled={draft.saving}
      />
      <HomepageConnector saved={homepage} />
      <ImmichConnector
        saved={immich}
        value={draft.value.immich}
        onChange={draft.changeImmich}
        disabled={draft.saving}
      />
      <VaultConnector
        saved={vault}
        value={draft.value.vault}
        onChange={draft.changeVault}
        disabled={draft.saving}
      />
      {showBar && (
        <div className="connectors-save" role="region" aria-label="Save connectors" {...PINNED_BAR}>
          <span className="connectors-save-status" role="status">
            {draft.saving && 'Connecting…'}
            {!draft.saving && draft.dirty && 'Unsaved changes'}
            {!draft.saving && !draft.dirty && draft.saved && 'Saved and reconnected.'}
          </span>
          {draft.error && <ErrorNotice>{draft.error}</ErrorNotice>}
          <div className="connectors-actions">
            <Button
              className="button button-quiet"
              onPress={draft.discard}
              isDisabled={draft.saving || !draft.dirty}
            >
              Discard
            </Button>
            <Button
              className="button button-primary"
              type="submit"
              isDisabled={draft.saving || !draft.dirty}
            >
              {draft.saving ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </div>
      )}
    </Form>
  );
};

// In alphabetical order, as the form shows them. Each one's name and mark are fixed, so they show
// for real above bones for its fields.
const CONNECTORS = [
  { name: 'Beszel', icon: <BeszelIcon size={20} colored />, fields: 2 },
  { name: 'Discord', icon: <DiscordIcon size={20} colored />, fields: 3 },
  { name: 'Google', icon: <GoogleIcon size={20} colored />, fields: 1 },
  { name: 'Home Assistant', icon: <HomeAssistantIcon size={20} colored />, fields: 2 },
  { name: 'Homepage', icon: <HomepageIcon size={20} colored />, fields: 0 },
  { name: 'Immich', icon: <ImmichIcon size={20} colored />, fields: 2 },
  { name: 'Vaultwarden', icon: <VaultwardenIcon size={20} colored />, fields: 4 },
];

const ConnectorsSkeleton: FC = () => (
  <div className="connectors" {...skeleton('Loading connectors')}>
    {CONNECTORS.map(({ name, icon, fields }, index) => (
      <section key={name} className="bot-card connector" style={wave(index * 3)}>
        <header className="connector-header">
          <span className="connector-icon">{icon}</span>
          <h3>{name}</h3>
          <Bone width={88} className="connector-status" />
        </header>
        <div className="connector-description">
          <Lines count={2} offset={index} />
        </div>
        <div className="connector-fields">
          {range(fields).map((field) => (
            <div key={field} className="field" data-setting-field>
              <Bone width={110} />
              <Bone height={44} className="bone-field" />
            </div>
          ))}
        </div>
      </section>
    ))}
  </div>
);

type Views = { [K in keyof ConnectorsFormProps]: ConnectorsFormProps[K] | undefined };

// Every connector's saved view, once all of them have loaded.
const allLoaded = (views: Views) =>
  Object.values(views).every(Boolean) ? (views as ConnectorsFormProps) : undefined;

export const ConnectorsPanel: FC = () => {
  const queries = {
    beszel: useHub('beszel'),
    discord: useDiscord(),
    home: useHomeAssistant(),
    vault: useVault(),
    google: useGoogle(),
    homepage: useHomepage(),
    immich: useHub('immich'),
  };

  const error = Object.values(queries).find((query) => query.error)?.error;

  const views = allLoaded({
    beszel: queries.beszel.data,
    discord: queries.discord.data,
    home: queries.home.data,
    vault: queries.vault.data,
    google: queries.google.data,
    homepage: queries.homepage.data,
    immich: queries.immich.data,
  });

  const form = views && <ConnectorsForm {...views} />;

  return (
    <section className="bot-panel" aria-labelledby="connectors-title">
      <header className="bot-panel-heading">
        <div>
          <h2 id="connectors-title">Connectors</h2>
          <p>Where Visor talks with you outside the app, and what else it can reach.</p>
        </div>
      </header>
      {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
      {!error && !form && <ConnectorsSkeleton />}
      {form}
    </section>
  );
};
