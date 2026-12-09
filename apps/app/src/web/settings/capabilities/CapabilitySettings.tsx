import { useQuery } from '@tanstack/react-query';
import {
  WEB_FETCH_PROVIDER_LABELS,
  WEB_FETCH_PROVIDERS,
  WEB_PROVIDER_AUTOMATIC,
  WEB_SEARCH_PROVIDER_LABELS,
  WEB_SEARCH_PROVIDERS,
} from '@visor/shared/settings/settings';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { SkillCheck } from '@visor/shared/setup/setup';
import { MCP_CONNECTING_POLL_MS, MCP_STATUS_WORDS } from '@visor/shared/tools/capabilities';
import type { Capabilities, McpServerInfo } from '@visor/shared/tools/capabilities';
import { toolInfo } from '@visor/shared/tools/tool-catalog';
import { errorText } from '@visor/ui/api';
import { Segment } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Fragment } from 'react';
import type { FC, ReactNode } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import { capabilitiesOptions } from '../data';
import { SkillsRootField } from '../DirectorySettings';
import type { SettingsGroupProps } from '../draft';
import { useRememberCounts } from '../remembered-counts';
import { turnFailure, useSettingChanges } from '../setting-changes';
import { InlineBone } from '../SettingsBones';
import { BundledSkillsPanel, BundledSkillStatus } from './BundledSkills';
import { compact, SCOPES, summary, useListViews } from './capability-list';
import type { CapabilityGroup, Fact, ListViews, Scope } from './capability-list';
import { CapabilityList } from './CapabilityList';
import { CapabilityListBones } from './CapabilitySkeleton';
import { SkillSlashOnly } from './SkillSlashOnly';
import type { ToolTab } from './tool-tabs';

const mcpStatus = (server: McpServerInfo) => {
  const words = MCP_STATUS_WORDS[server.status];

  if (server.status === 'connected') {
    return `${words} · ${server.tools} ${server.tools === 1 ? 'tool' : 'tools'}`;
  }

  return server.status === 'error' && server.error ? `${words}: ${server.error}` : words;
};

const KeyStatus: FC<{ keys: Capabilities['webKeys'] | undefined }> = ({ keys }) =>
  WEB_SEARCH_PROVIDERS.map((id) => {
    const found = keys && (keys[id] ? 'found' : 'missing');

    return (
      <Fragment key={id}>
        {' '}
        {WEB_SEARCH_PROVIDER_LABELS[id]} key {found ?? <InlineBone chars={7} />}.
      </Fragment>
    );
  });

type ChoiceProps = {
  label: string;
  name: keyof Pick<SettingsValues, 'webSearchProvider' | 'webFetchProvider'>;
  value: string | undefined;
  choices: readonly (readonly [string, string])[];
  description: ReactNode;
  disabled: boolean;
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
  >
    <Label>{label}</Label>
    <div className="segmented">
      {[['auto', WEB_PROVIDER_AUTOMATIC.label] as const, ...choices].map(([id, text]) => (
        <Segment value={id} key={id}>
          {text}
        </Segment>
      ))}
    </div>
    <Text slot="description">{description}</Text>
  </RadioGroup>
);

const Count: FC<{ tokens: number }> = ({ tokens }) => (
  <span className="mono">{compact(tokens)}</span>
);

type Tool = Capabilities['tools'][number];

const toolScope = (name: string): Scope => toolInfo(name)?.scope ?? 'every';

const toolFacts = (tool: Tool, on: boolean, total: number): Fact[] => {
  const scope = toolScope(tool.name);
  const where = tool.deferred ? 'on demand tools add once loaded' : 'sent with every chat';

  return [
    { label: 'Applies to', value: SCOPES.find(({ id }) => id === scope)?.label },
    {
      label: 'Loaded',
      value: tool.deferred
        ? 'On demand, once an agent asks for it'
        : `With every ${scope === 'every' ? 'chat' : 'chat it applies to'}, from the first message`,
    },
    {
      label: 'Size',
      value: on ? (
        <>
          <Count tokens={tool.tokens} /> of the <Count tokens={total} /> tokens {where}
        </>
      ) : (
        <>
          <Count tokens={tool.tokens} /> tokens, none sent while it&apos;s off
        </>
      ),
    },
  ];
};

const toolGroups = (tools: Tool[], off: readonly string[] = []): CapabilityGroup[] =>
  [
    { id: 'always', title: 'Sent with every chat', deferred: false },
    { id: 'demand', title: 'Loaded on demand', deferred: true },
  ].flatMap(({ id, title, deferred }) => {
    const mine = tools.filter((tool) => tool.deferred === deferred);
    const on = (tool: Tool) => tool.required || !off.includes(tool.name);
    const total = mine.reduce((sum, tool) => sum + (on(tool) ? tool.tokens : 0), 0);

    const items = mine.map((tool) => ({
      name: tool.name,
      brief: summary(tool.description),
      description: tool.description,
      on: on(tool),
      ...(tool.required
        ? { lock: { label: 'Always on', note: 'Always on: Visor needs it.' } }
        : {}),
      scope: toolScope(tool.name),
      tokens: tool.tokens,
      facts: toolFacts(tool, on(tool), total),
    }));

    return items.length ? [{ id, title, items }] : [];
  });

type Skill = Capabilities['skills'][number];

const bundledOriginLabel = (check: SkillCheck | undefined, bundled: boolean) => {
  if (check?.origin === 'cli') {
    return `Bundled with ${check.cliName ?? 'custom'} CLI`;
  }

  return bundled || check ? 'Bundled with Visor' : 'Your skills directory';
};

const skillFacts = (
  skill: Skill,
  on: boolean,
  check: SkillCheck | undefined,
  disabled: boolean,
): Fact[] => [
  { label: 'Comes from', value: bundledOriginLabel(check, skill.bundled) },
  ...(check?.status
    ? [{ label: 'Bundled copy', value: <BundledSkillStatus check={check} disabled={disabled} /> }]
    : []),
  {
    label: 'Loaded',
    value: skill.manualOnly
      ? `On slash command only: when you run /skill:${skill.name}`
      : 'Its description goes with every chat. The skill itself loads when an agent uses it.',
  },
  {
    label: 'Size',
    value: skill.manualOnly ? (
      'None, as agents never see it'
    ) : (
      <>
        <Count tokens={skill.tokens} /> tokens for its description
        {on ? '' : ", none sent while it's off"}
      </>
    ),
  },
  { label: 'On slash command only', value: <SkillSlashOnly skill={skill} /> },
];

const skillGroups = (
  skills: Skill[],
  off: readonly string[] = [],
  bundledChecks: readonly SkillCheck[] = [],
  disabled = false,
): CapabilityGroup[] => {
  const checksByName = new Map(bundledChecks.map((check) => [check.name, check]));

  return [
    { id: 'bundled', title: 'Bundled with Visor', bundled: true },
    { id: 'own', title: 'Your own', bundled: false },
  ].flatMap(({ id, title, bundled }) => {
    const items = skills
      .filter((skill) => skill.bundled === bundled)
      .map((skill) => {
        const on = !skill.manualOnly && !off.includes(skill.name);
        const check = checksByName.get(skill.name);
        const text = summary(skill.description);
        const brief = check?.status === 'outdated' ? `Update available · ${text}` : text;

        return {
          name: skill.name,
          brief,
          description: skill.description,
          on,
          ...(skill.manualOnly
            ? {
                lock: {
                  label: 'On slash command only',
                  note: 'Its own file keeps it to its slash command. The switch below changes that.',
                },
              }
            : {}),
          tokens: skill.tokens,
          facts: skillFacts(skill, on, check, disabled),
        };
      });

    return items.length ? [{ id, title, items }] : [];
  });
};

// One server a row, with no groups: a server's tools aren't listed, so there's nothing to sum.
const serverGroups = (servers: McpServerInfo[], off: readonly string[] = []): CapabilityGroup[] => [
  {
    id: 'servers',
    items: servers.map((server) => ({
      name: server.name,
      brief: [mcpStatus(server), server.description].filter(Boolean).join(' · '),
      description: server.description,
      on: !off.includes(server.name),
      facts: [
        { label: 'Status', value: mcpStatus(server) },
        {
          label: 'Runs',
          value: server.transport === 'stdio' ? 'As a command on this Mac' : 'Over HTTP',
        },
      ],
    })),
  },
];

type CapabilitySectionProps = SettingsGroupProps & {
  views: ListViews;
  capabilities: Capabilities | undefined;
};

const ToolsSection: FC<CapabilitySectionProps> = ({ value, disabled, capabilities, views }) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section" data-setting-id="disabledTools">
      <legend>Tools</legend>
      <p className="settings-section-description">
        What agents can call. A chat gets only the tools that apply to it, and on demand tools load
        only when an agent asks.
      </p>
      <ProviderChoice
        label="Web search"
        name="webSearchProvider"
        value={value.webSearchProvider}
        choices={WEB_SEARCH_PROVIDERS.map((id) => [id, WEB_SEARCH_PROVIDER_LABELS[id]] as const)}
        description={
          <>
            {WEB_PROVIDER_AUTOMATIC.search}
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
        choices={WEB_FETCH_PROVIDERS.map((id) => [id, WEB_FETCH_PROVIDER_LABELS[id]] as const)}
        description={WEB_PROVIDER_AUTOMATIC.fetch}
        disabled={disabled}
        onPick={(choice) =>
          changes.set(
            'webFetchProvider',
            WEB_FETCH_PROVIDERS.find((provider) => provider === choice),
            'change how web pages are read',
          )
        }
      />
      {capabilities ? (
        <CapabilityList
          label="Tools"
          view={views.of('Tools')}
          onView={(change) => views.change('Tools', change)}
          noun={['tool', 'tools']}
          disabled={disabled}
          groups={toolGroups(capabilities.tools, value.disabledTools)}
          onToggle={(name, on) =>
            changes.list('disabledTools', name, !on, turnFailure(on, `the ${name} tool`))
          }
        />
      ) : (
        <CapabilityListBones label="Tools" list="tools" />
      )}
    </fieldset>
  );
};

const SkillsSection: FC<CapabilitySectionProps> = ({
  value,
  onChange,
  disabled,
  capabilities,
  views,
}) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section" data-setting-id="disabledSkills">
      <legend>Skills</legend>
      <p className="settings-section-description">
        From your skills directory. Visor's agents skip a skill that's off. A locked one runs only
        from its slash command in every tool, because its own file says so.
      </p>
      <SkillsRootField value={value} onChange={onChange} disabled={disabled} />
      {!capabilities && <CapabilityListBones label="Skills" list="skills" />}
      {capabilities?.skills.length === 0 && (
        <p className="settings-section-description">No skills found in {value.skillsRoot}.</p>
      )}
      {capabilities && (
        <CapabilityList
          label="Skills"
          view={views.of('Skills')}
          onView={(change) => views.change('Skills', change)}
          noun={['skill', 'skills']}
          disabled={disabled}
          groups={skillGroups(
            capabilities.skills,
            value.disabledSkills,
            capabilities.bundledSkills,
            disabled,
          )}
          onToggle={(name, on) =>
            changes.list('disabledSkills', name, !on, turnFailure(on, `the ${name} skill`))
          }
        />
      )}
      {capabilities?.bundledSkills && (
        <BundledSkillsPanel skills={capabilities.bundledSkills} disabled={disabled} />
      )}
    </fieldset>
  );
};

const McpServersSection: FC<CapabilitySectionProps> = ({
  value,
  disabled,
  capabilities,
  views,
}) => {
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
          view={views.of('MCP servers')}
          onView={(change) => views.change('MCP servers', change)}
          noun={['server', 'servers']}
          disabled={disabled}
          groups={serverGroups(capabilities.mcpServers, value.disabledMcpServers)}
          onToggle={(name, on) =>
            changes.list('disabledMcpServers', name, !on, turnFailure(on, `the ${name} MCP server`))
          }
        />
      )}
    </fieldset>
  );
};

const PARTS: Record<ToolTab, FC<CapabilitySectionProps>> = {
  tools: ToolsSection,
  skills: SkillsSection,
  mcp: McpServersSection,
};

type CapabilitySettingsProps = SettingsGroupProps & {
  tab: ToolTab;
};

export const CapabilitySettings: FC<CapabilitySettingsProps> = ({
  value,
  onChange,
  disabled,
  tab,
}) => {
  const capabilities = useQuery({
    ...capabilitiesOptions,
    refetchInterval: (query) =>
      query.state.data?.mcpServers.some((server) => server.status === 'connecting')
        ? MCP_CONNECTING_POLL_MS
        : false,
  });

  const { data } = capabilities;
  const views = useListViews();
  const group = { value, onChange, disabled, capabilities: data, views };

  useRememberCounts(
    data && {
      tools: data.tools.length,
      'tools:onDemand': data.tools.filter((tool) => tool.deferred).length,
      skills: data.skills.length,
      'skills:bundled': data.skills.filter((skill) => skill.bundled).length,
      mcpServers: data.mcpServers.length,
    },
  );

  if (capabilities.error) {
    return (
      <div className="settings-group">
        <ErrorNotice retry={() => void capabilities.refetch()}>
          {errorText(capabilities.error)}
        </ErrorNotice>
        {tab === 'skills' && (
          <fieldset className="settings-section">
            <legend>Skills</legend>
            <SkillsRootField value={value} onChange={onChange} disabled={disabled} />
          </fieldset>
        )}
      </div>
    );
  }

  const Part = PARTS[tab];

  return (
    <div className="settings-group">
      <Part {...group} />
    </div>
  );
};
