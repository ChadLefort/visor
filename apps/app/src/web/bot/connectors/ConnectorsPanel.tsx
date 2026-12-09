import type { HomepageSettingsView } from '@visor/shared/integrations/homepage';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import {
  BeszelIcon,
  DiscordIcon,
  GoogleIcon,
  HomeAssistantIcon,
  HomepageIcon,
  ImmichIcon,
  VaultwardenIcon,
} from '@visor/ui/marks/BrandIcons';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { PINNED_BAR } from '~/web/shared/layout/pinned-bar';
import {
  heightOf,
  useRememberedHeights,
  useRememberHeights,
} from '~/web/shared/remembered-heights';

import { BeszelConnector } from './BeszelConnector';
import { useConnectors } from './connector-hooks';
import type { ConnectorViews } from './connector-hooks';
import { useConnectorsDraft } from './connectors-draft';
import { DiscordConnector } from './DiscordConnector';
import { GoogleConnector } from './GoogleConnector';
import { HomeAssistantConnector } from './HomeAssistantConnector';
import { useHomepage } from './homepage-hooks';
import { HomepageConnector } from './HomepageConnector';
import { ImmichConnector } from './ImmichConnector';
import { VaultConnector } from './VaultConnector';

type ConnectorsSaveBarProps = { draft: ReturnType<typeof useConnectorsDraft> };

const ConnectorsSaveBar: FC<ConnectorsSaveBarProps> = ({ draft }) => (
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
        onPress={draft.save}
        isDisabled={draft.saving || !draft.dirty}
      >
        {draft.saving ? 'Saving...' : 'Save changes'}
      </Button>
    </div>
  </div>
);

type ConnectorsFormProps = { saved: ConnectorViews; homepage: HomepageSettingsView };

const ConnectorsForm: FC<ConnectorsFormProps> = ({ saved, homepage }) => {
  const draft = useConnectorsDraft(saved);
  const showBar = draft.dirty || draft.saving || draft.saved || Boolean(draft.error);

  return (
    <div className="connectors">
      <BeszelConnector saved={saved.beszel} {...draft.part('beszel')} />
      <DiscordConnector saved={saved.discord} {...draft.part('discord')} />
      <GoogleConnector saved={saved.google} {...draft.part('google')} />
      <HomeAssistantConnector saved={saved['home-assistant']} {...draft.part('home-assistant')} />
      <HomepageConnector saved={homepage} />
      <ImmichConnector saved={saved.immich} {...draft.part('immich')} />
      <VaultConnector saved={saved.vault} {...draft.part('vault')} />
      {showBar && <ConnectorsSaveBar draft={draft} />}
    </div>
  );
};

type Wrapping = [wide: number, phone: number];

type ConnectorBones = {
  name: string;
  icon: ReactNode;
  description: Wrapping;
  facts?: number[];
  fields: (Wrapping | { wide: Wrapping })[];
  sections?: Wrapping[];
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
    description: [3, 5],
    fields: [
      [2, 3],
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

export const ConnectorsPanel: FC = () => {
  const connectors = useConnectors();
  const homepage = useHomepage();
  const error = connectors.error ?? homepage.error;

  const form = connectors.views && homepage.data && (
    <ConnectorsForm saved={connectors.views} homepage={homepage.data} />
  );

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
