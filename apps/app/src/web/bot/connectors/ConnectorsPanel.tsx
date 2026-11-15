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
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { type FC, type ReactNode, useState } from 'react';
import { Form } from 'react-aria-components';

import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '@/web/shared/remembered-heights';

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

/** Lines of a fixed text: on a wide screen, and on a phone, where it wraps onto more. */
type Wrapping = [wide: number, phone: number];

type ConnectorBones = {
  name: string;
  icon: ReactNode;
  description: Wrapping;
  /** The widths of the facts it lists once connected. */
  facts?: number[];
  /** Each field by its help text's lines; a wide one, like Google's login, is a text area. */
  fields: (Wrapping | { wide: Wrapping })[];
  /** Sections below the fields, like Home Assistant's voice, by their height. */
  sections?: Wrapping[];
  /** The width of the button under the fields, like Disconnect. */
  button?: number;
};

// In alphabetical order, as the form shows them, each as it usually lands: connected where a home
// lab has it. Each one's name and mark are fixed, so they show for real above bones for the rest.
const CONNECTORS: ConnectorBones[] = [
  {
    name: 'Beszel',
    icon: <BeszelIcon size={20} colored />,
    description: [2, 4],
    facts: [64, 188],
    fields: [
      [1, 1],
      [3, 5],
    ],
    button: 104,
  },
  {
    name: 'Discord',
    icon: <DiscordIcon size={20} colored />,
    description: [2, 4],
    fields: [
      [2, 3],
      [2, 4],
      [2, 2],
    ],
  },
  {
    name: 'Google',
    icon: <GoogleIcon size={20} colored />,
    description: [2, 3],
    facts: [54],
    fields: [{ wide: [2, 5] }],
    button: 104,
  },
  {
    name: 'Home Assistant',
    icon: <HomeAssistantIcon size={20} colored />,
    description: [1, 2],
    facts: [166, 70],
    fields: [
      [1, 1],
      [2, 3],
    ],
    sections: [
      [321, 437],
      [297, 451],
    ],
  },
  {
    name: 'Homepage',
    icon: <HomepageIcon size={20} colored />,
    description: [2, 4],
    fields: [],
    button: 105,
  },
  {
    name: 'Immich',
    icon: <ImmichIcon size={20} colored />,
    description: [2, 3],
    fields: [
      [1, 1],
      [3, 5],
    ],
  },
  {
    name: 'Vaultwarden',
    icon: <VaultwardenIcon size={20} colored />,
    description: [2, 5],
    fields: [
      [1, 1],
      [1, 2],
      [2, 2],
      [2, 2],
      [2, 2],
    ],
  },
];

// A fixed text's lines, with the ones it wraps onto only on a phone.
const WrappingLines: FC<{ lines: Wrapping; offset?: number }> = ({
  lines: [wide, phone],
  offset = 0,
}) =>
  range(Math.max(wide, phone)).map((line) => (
    <Bone
      key={line}
      width={line === phone - 1 ? '42%' : lineWidth(line + offset)}
      className={line < wide ? undefined : 'bot-phone-line'}
    />
  ));

const FieldSkeleton: FC<{ field: ConnectorBones['fields'][number] }> = ({ field }) => {
  const wide = !Array.isArray(field);

  return (
    <div className={wide ? 'field connector-wide' : 'field'}>
      <Bone width={110} className="field-label" />
      <Bone height={wide ? 122 : 'var(--control-height)'} className="bone-field" />
      <span className="field-description skeleton-stack">
        <WrappingLines lines={wide ? field.wide : field} />
      </span>
    </div>
  );
};

type ConnectorSkeletonProps = {
  connector: ConnectorBones;
  index: number;
  height?: { blockSize: number };
};

const ConnectorSkeleton: FC<ConnectorSkeletonProps> = ({
  connector: { name, icon, description, facts = [], fields, sections = [], button },
  index,
  height,
}) => (
  <section className="bot-card connector" style={{ ...wave(index * 3), ...height }}>
    <header className="connector-header">
      <span className="connector-icon">{icon}</span>
      <h3>{name}</h3>
      <Bone width={88} className="connector-status" />
    </header>
    <div className="connector-description skeleton-stack">
      <WrappingLines lines={description} offset={index} />
    </div>
    {facts.length > 0 && (
      <ul className="bot-facts">
        {facts.map((width) => (
          <li key={width}>
            <Bone width={width} />
          </li>
        ))}
      </ul>
    )}
    <div className="connector-fields">
      {fields.map((field, at) => (
        <FieldSkeleton key={at} field={field} />
      ))}
      {sections.map(([wide, phone]) => (
        <div key={wide} className="connector-voice">
          <Bone height={wide} className="bone-box bot-wide-line" />
          <Bone height={phone} className="bone-box bot-phone-line" />
        </div>
      ))}
      {button && (
        <div className="bot-card-footer">
          <Bone
            width={button}
            height="var(--control-height)"
            className="bone-box connector-remove"
          />
        </div>
      )}
    </div>
  </section>
);

// Each connector as tall as it showed last time here, its wrapped description and all.
const ConnectorsSkeleton: FC = () => {
  const heights = useRememberedHeights('bot:connectors');

  return (
    <div className="connectors" {...skeleton('Loading connectors')}>
      {CONNECTORS.map((connector, index) => (
        <ConnectorSkeleton
          key={connector.name}
          connector={connector}
          index={index}
          height={heightOf(heights, index)}
        />
      ))}
    </div>
  );
};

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
  const [panel, setPanel] = useState<HTMLElement | null>(null);

  useRememberHeights('bot:connectors', form ? panel : null, { items: '.connectors > .connector' });

  return (
    <section ref={setPanel} className="bot-panel" aria-labelledby="connectors-title">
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
