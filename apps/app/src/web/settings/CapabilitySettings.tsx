import { useQuery } from '@tanstack/react-query';
import type { Capabilities, McpServerInfo } from '@visor/shared/capabilities';
import {
  type SettingsValues,
  WEB_FETCH_PROVIDERS,
  WEB_SEARCH_PROVIDERS,
} from '@visor/shared/settings';
import { toolInfo } from '@visor/shared/tool-catalog';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, Fragment, type ReactNode, useState } from 'react';
import { Label, Radio, RadioGroup, Switch, Text } from 'react-aria-components';

import { useRememberHeights } from '@/web/shared/remembered-heights';

import { CapabilityListBones } from './CapabilitySkeleton';
import { capabilitiesOptions } from './data';
import type { SettingsGroupProps } from './draft';
import { useRememberCounts } from './remembered-counts';
import { turnFailure, useSettingChanges } from './setting-changes';
import { InlineBone } from './SettingsBones';
import { PanelFilter, SettingsPanel } from './SettingsPanel';

const summary = (description: string) =>
  /^[\s\S]*?[.!?](?=\s|$)/.exec(description)?.[0] ?? description;

const mcpStatus = (server: McpServerInfo) => {
  switch (server.status) {
    case 'connected':
      return `Connected · ${server.tools} ${server.tools === 1 ? 'tool' : 'tools'}`;
    case 'connecting':
      return 'Connecting…';
    case 'off':
      return 'Off';
    case 'error':
      return `Couldn't connect${server.error ? `: ${server.error}` : ''}`;
  }
};

const KEYS = [
  ['Brave', 'brave'],
  ['Firecrawl', 'firecrawl'],
] as const;

// Whether each key is set, or a bone the width of the word while capabilities load.
const KeyStatus: FC<{ keys: Capabilities['webKeys'] | undefined }> = ({ keys }) =>
  KEYS.map(([name, id]) => {
    const found = keys && (keys[id] ? 'found' : 'missing');

    return (
      <Fragment key={id}>
        {' '}
        {name} key {found ?? <InlineBone chars={7} />}.
      </Fragment>
    );
  });

type ChoiceProps = {
  label: string;
  name: keyof Pick<SettingsValues, 'webSearchProvider' | 'webFetchProvider'>;
  value: string | undefined;
  choices: [string, string][];
  description: ReactNode;
  disabled: boolean;
  /** Saves the pick at once, as a switch does; Automatic is `auto`. */
  onPick: (choice: string) => void;
};

const ProviderChoice: FC<ChoiceProps> = ({
  label,
  name,
  value,
  choices,
  description,
  disabled,
  onPick,
}) => (
  <RadioGroup
    className="field"
    name={name}
    data-setting-id={name}
    value={value ?? 'auto'}
    orientation="horizontal"
    isDisabled={disabled}
    onChange={onPick}
    data-setting-field
  >
    <Label>{label}</Label>
    <div className="segmented">
      {choices.map(([id, text]) => (
        <Radio className="segment" value={id} key={id}>
          {text}
        </Radio>
      ))}
    </div>
    <Text slot="description">{description}</Text>
  </RadioGroup>
);

type CapabilityItem = {
  name: string;
  detail: string;
  on: boolean;
  locked: boolean;
  /** A word beside the name, like how the tool reaches agents. */
  tag?: string;
  /** The conversations a tool reaches, when it isn't every one. */
  scope?: string;
  /** About what it adds to each request it's in. */
  tokens?: number;
};

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

const tokensText = (tokens: number) => `${compact.format(tokens)} tokens`;

type CapabilityListProps = {
  label: string;
  items: CapabilityItem[];
  onToggle: (name: string, on: boolean) => void;
  disabled: boolean;
};

const ON_DEMAND = 'On demand';

// The conversations a scoped tool reaches, named as the docs name them. A chat outside every project
// is a general chat, whatever started it; anything in a project, and every ticket, is the other.
const SCOPES = { personal: 'General chats', development: 'Project chats, tickets' } as const;

const scopeOf = (tool: string) => {
  const scope = toolInfo(tool)?.scope;

  return scope ? { scope: SCOPES[scope] } : {};
};

// The last two only show in lists that have such items, which is just Tools.
const VIEWS: { name: string; shows: (item: CapabilityItem) => boolean; always?: true }[] = [
  { name: 'All', shows: () => true, always: true },
  { name: 'On', shows: (item) => item.on, always: true },
  { name: 'Off', shows: (item) => !item.on, always: true },
  { name: ON_DEMAND, shows: (item) => item.tag === ON_DEMAND },
  { name: 'Always on', shows: (item) => item.locked && item.on },
];

type ViewChoiceProps = {
  label: string;
  items: CapabilityItem[];
  value: string;
  onChange: (view: string) => void;
};

const ViewChoice: FC<ViewChoiceProps> = ({ label, items, value, onChange }) => (
  <RadioGroup
    className="segmented"
    aria-label={`Show ${label.toLowerCase()}`}
    orientation="horizontal"
    value={value}
    onChange={onChange}
  >
    {VIEWS.map(({ name, shows, always }) => {
      const count = items.filter(shows).length;

      return always || count ? (
        <Radio className="segment" value={name} key={name} aria-label={`${name}, ${count}`}>
          {name}
          <span className="segment-count">{count}</span>
        </Radio>
      ) : undefined;
    })}
  </RadioGroup>
);

const CapabilityList: FC<CapabilityListProps> = ({ label, items, onToggle, disabled }) => {
  const [filter, setFilter] = useState('');
  const [view, setView] = useState('All');
  // Rows switched under this view stay until it or the filter changes, so they don't vanish from
  // under the pointer and focus.
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const query = filter.trim().toLowerCase();
  const shows = VIEWS.find(({ name }) => name === view)?.shows ?? (() => true);

  // The text filter reads the tags too, so typing a scope like "general chats" narrows to it.
  const shown = items.filter(
    (item) =>
      (kept.has(item.name) || shows(item)) &&
      [item.name, item.detail, item.tag, item.scope].join(' ').toLowerCase().includes(query),
  );

  const changeFilter = (next: string) => {
    setFilter(next);
    setKept(new Set());
  };

  const changeView = (next: string) => {
    setView(next);
    setKept(new Set());
  };

  const [rows, setRows] = useState<HTMLUListElement | null>(null);

  // Every row as tall as it is, its description wrapped on a phone, for the next visit's bones;
  // only the whole list, unfiltered.
  useRememberHeights(`settings:${label}`, shown.length === items.length ? rows : null);

  if (!items.length) return null;

  return (
    <SettingsPanel
      title={label}
      toolbar={
        <>
          <PanelFilter label={label} value={filter} onChange={changeFilter} />
          <ViewChoice label={label} items={items} value={view} onChange={changeView} />
          <span className="settings-panel-count">
            {items.filter((item) => item.on).length} of {items.length} on
          </span>
        </>
      }
    >
      <ul ref={setRows} className="capability-list" aria-label={label}>
        {shown.map((item) => (
          <li key={item.name}>
            <Switch
              className="switch capability-switch"
              isSelected={item.on}
              isDisabled={disabled || item.locked}
              onChange={(on) => {
                setKept((names) => new Set(names).add(item.name));
                onToggle(item.name, on);
              }}
              data-setting-field
            >
              <span className="settings-switch-label" data-setting-label>
                <strong className="mono">
                  <span className="capability-name">{item.name}</span>
                  {item.tag && <span className="capability-tag">{item.tag}</span>}
                  {item.tokens ? (
                    <span className="capability-tokens">{tokensText(item.tokens)}</span>
                  ) : undefined}
                  {item.scope && <span className="badge capability-scope">{item.scope}</span>}
                </strong>
                <span>{item.detail}</span>
              </span>
              <span className="switch-track" aria-hidden="true" />
            </Switch>
          </li>
        ))}
        {!shown.length && (
          <li className="capability-empty">
            {query ? `Nothing matches “${filter}”.` : 'Nothing here.'}
          </li>
        )}
      </ul>
    </SettingsPanel>
  );
};

type CapabilitySectionProps = Pick<SettingsGroupProps, 'value' | 'disabled'> & {
  /** None while they load, when the lists and what they add up to are bones. */
  capabilities: Capabilities | undefined;
};

// About how many tokens, or a bone that wide until it's known.
const Tokens: FC<{ tokens: number | undefined }> = ({ tokens }) =>
  tokens === undefined ? (
    <>
      <InlineBone chars={4} /> tokens
    </>
  ) : (
    tokensText(tokens)
  );

type BurdenProps = { capabilities: Capabilities | undefined; off: readonly string[] | undefined };

const ToolBurden: FC<BurdenProps> = ({ capabilities, off = [] }) => {
  const on = capabilities?.tools.filter((tool) => tool.required || !off.includes(tool.name));

  const sum = (deferred: boolean) =>
    on
      ?.filter((tool) => tool.deferred === deferred)
      .reduce((total, tool) => total + tool.tokens, 0);

  return (
    <>
      The tools always offered come to about <Tokens tokens={sum(false)} />, though each chat only
      gets the ones it uses. On demand ones add up to <Tokens tokens={sum(true)} /> more once
      loaded.
    </>
  );
};

const SkillBurden: FC<BurdenProps> = ({ capabilities, off = [] }) => (
  <>
    The skills list adds about{' '}
    <Tokens
      tokens={capabilities?.skills
        .filter((skill) => !off.includes(skill.name))
        .reduce((total, skill) => total + skill.tokens, 0)}
    />{' '}
    to every request.
  </>
);

// Each switch and provider pick here saves the moment it changes.
const ToolsSection: FC<CapabilitySectionProps> = ({ value, disabled, capabilities }) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section" data-setting-id="disabledTools">
      <legend>Tools</legend>
      <p className="settings-section-description">
        What agents can call, in every task and chat. On demand tools load only when an agent asks
        for them, so they take up no room until then.
      </p>
      <ProviderChoice
        label="Web search"
        name="webSearchProvider"
        value={value.webSearchProvider}
        choices={[
          ['auto', 'Automatic'],
          ['brave', 'Brave'],
          ['firecrawl', 'Firecrawl'],
        ]}
        description={
          <>
            Automatic uses Brave, then Firecrawl.
            <KeyStatus keys={capabilities?.webKeys} />
          </>
        }
        disabled={disabled}
        onPick={(choice) =>
          changes.set(
            'webSearchProvider',
            WEB_SEARCH_PROVIDERS.find((provider) => provider === choice),
            'change the web search provider',
          )
        }
      />
      <ProviderChoice
        label="Reading web pages"
        name="webFetchProvider"
        value={value.webFetchProvider}
        choices={[
          ['auto', 'Automatic'],
          ['firecrawl', 'Firecrawl'],
          ['direct', 'Direct'],
        ]}
        description="Automatic tries Firecrawl, then reads the page directly."
        disabled={disabled}
        onPick={(choice) =>
          changes.set(
            'webFetchProvider',
            WEB_FETCH_PROVIDERS.find((provider) => provider === choice),
            'change how web pages are read',
          )
        }
      />
      <p className="settings-section-description">
        <ToolBurden capabilities={capabilities} off={value.disabledTools} />
      </p>
      {capabilities ? (
        <CapabilityList
          label="Tools"
          disabled={disabled}
          items={capabilities.tools.map((tool) => ({
            name: tool.name,
            detail: tool.required ? 'Always on: Visor needs it.' : summary(tool.description),
            on: tool.required || !value.disabledTools?.includes(tool.name),
            locked: tool.required,
            tokens: tool.tokens,
            ...(tool.deferred ? { tag: ON_DEMAND } : {}),
            ...scopeOf(tool.name),
          }))}
          onToggle={(name, on) =>
            changes.list('disabledTools', name, !on, turnFailure(on, `the ${name} tool`))
          }
        />
      ) : (
        <CapabilityListBones label="Tools" list="tools" views={[ON_DEMAND, 'Always on']} />
      )}
    </fieldset>
  );
};

const SkillsSection: FC<CapabilitySectionProps> = ({ value, disabled, capabilities }) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section" data-setting-id="disabledSkills">
      <legend>Skills</legend>
      <p className="settings-section-description">
        From your skills folder.{' '}
        <SkillBurden capabilities={capabilities} off={value.disabledSkills} />
      </p>
      {!capabilities && <CapabilityListBones label="Skills" list="skills" />}
      {capabilities?.skills.length === 0 && (
        <p className="settings-section-description">No skills found in {value.skillsRoot}.</p>
      )}
      {capabilities && (
        <CapabilityList
          label="Skills"
          disabled={disabled}
          items={capabilities.skills.map((skill) => ({
            name: skill.name,
            detail: skill.manualOnly
              ? 'Its own settings keep it from agents.'
              : summary(skill.description),
            on: !skill.manualOnly && !value.disabledSkills?.includes(skill.name),
            locked: skill.manualOnly,
            tokens: skill.tokens,
          }))}
          onToggle={(name, on) =>
            changes.list('disabledSkills', name, !on, turnFailure(on, `the ${name} skill`))
          }
        />
      )}
    </fieldset>
  );
};

const McpServersSection: FC<CapabilitySectionProps> = ({ value, disabled, capabilities }) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section" data-setting-id="disabledMcpServers">
      <legend>MCP servers</legend>
      <p className="settings-section-description">
        From Pi&apos;s <span className="mono">mcp.json</span>, shared with the Pi CLI.
      </p>
      {!capabilities && <CapabilityListBones label="MCP servers" list="mcpServers" />}
      {capabilities?.mcpServers.length === 0 && (
        <p className="settings-section-description">
          No servers in <span className="mono">~/.pi/agent/mcp.json</span>.
        </p>
      )}
      {capabilities && (
        <CapabilityList
          label="MCP servers"
          disabled={disabled}
          items={capabilities.mcpServers.map((server) => ({
            name: server.name,
            detail: [mcpStatus(server), server.description].filter(Boolean).join(' · '),
            on: !value.disabledMcpServers?.includes(server.name),
            locked: false,
          }))}
          onToggle={(name, on) =>
            changes.list('disabledMcpServers', name, !on, turnFailure(on, `the ${name} MCP server`))
          }
        />
      )}
    </fieldset>
  );
};

export const CapabilitySettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const capabilities = useQuery({
    ...capabilitiesOptions,
    refetchInterval: (query) =>
      query.state.data?.mcpServers.some((server) => server.status === 'connecting') ? 2000 : false,
  });

  const { data } = capabilities;
  const group = { value, disabled, capabilities: data };

  useRememberCounts(
    data && {
      tools: data.tools.length,
      'tools:onDemand': data.tools.filter((tool) => tool.deferred).length,
      skills: data.skills.length,
      mcpServers: data.mcpServers.length,
    },
  );

  if (capabilities.error)
    return (
      <div className="settings-group">
        <ErrorNotice retry={() => void capabilities.refetch()}>
          {errorText(capabilities.error)}
        </ErrorNotice>
      </div>
    );

  return (
    <div className="settings-group">
      <ToolsSection {...group} />
      <SkillsSection {...group} />
      <McpServersSection {...group} />
    </div>
  );
};
