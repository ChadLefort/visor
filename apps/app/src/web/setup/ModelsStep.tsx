import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { IMAGE_LOGIN, type ModelLoginStatus, type ModelProvider } from '@visor/shared/setup';
import { ClaudeIcon } from '@visor/ui/BrandIcons';
import { Button, IconButton } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { Loading } from '@visor/ui/ui';
import { copyText } from '@visor/ui/useCopy';
import { ChevronDown, Copy, KeyRound } from 'lucide-react';
import { type FC, useState } from 'react';
import { Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { ModelPicker } from '@/web/runs/model/ModelPicker';
import type { SettingsGroupProps } from '@/web/settings/draft';
import { useModelLogins, useStartModelLogin } from '@/web/settings/model-logins/api';
import { LoginPanel, ProviderCard } from '@/web/settings/model-logins/ProviderLogin';
import { ThinkingSelect } from '@/web/settings/ModelSettings';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';

import { implicitModel } from './providers';
import { SetupOption } from './SetupOption';
import '@/web/settings/assets/settings.css';

const copy = (text: string) => void copyText(text);

type ProviderSelectProps = {
  providers: ModelProvider[];
  value?: string;
  onChange: (id?: string) => void;
};

const ProviderSelect: FC<ProviderSelectProps> = ({ providers, value, onChange }) => (
  <Select
    className="field"
    value={value ?? null}
    onChange={(key) => onChange(typeof key === 'string' ? key : undefined)}
    data-setting-field
  >
    <Label>Provider</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox items={providers}>
        {(provider) => <ListBoxItem id={provider.id}>{provider.name}</ListBoxItem>}
      </ListBox>
    </Popover>
  </Select>
);

type ProvidersProps = { providers: ModelProvider[]; waiting: boolean };

const ApiKeyStart: FC<ProvidersProps> = ({ providers, waiting }) => {
  const keyed = providers.filter((provider) => provider.apiKey);
  const [chosen, setChosen] = useState<string | undefined>(keyed[0]?.id);
  const start = useStartModelLogin();

  if (!keyed.length) return <p className="setup-muted">No provider here takes an API key.</p>;

  return (
    <div className="setup-key">
      <ProviderSelect providers={keyed} value={chosen} onChange={setChosen} />
      <Button
        className="button"
        isDisabled={!chosen || waiting || start.isPending}
        onPress={() =>
          chosen &&
          start.mutate(
            { provider: chosen, method: 'api_key' },
            { onError: (error) => toast.error("Couldn't start adding the key", { error }) },
          )
        }
      >
        <KeyRound size={16} aria-hidden="true" />
        Add a key
      </Button>
    </div>
  );
};

const ProviderList: FC<ProvidersProps> = ({ providers, waiting }) => {
  const start = useStartModelLogin();

  return (
    <ul className="setup-providers">
      {providers
        // Image generation runs no models, so it waits in Settings rather than here.
        .filter((provider) => provider.signIn && provider.id !== IMAGE_LOGIN)
        .map((provider) => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            busy={start.isPending || waiting}
            onSignIn={({ id, name }) =>
              start.mutate(
                { provider: id, method: 'oauth' },
                {
                  onError: (error) =>
                    toast.error(`Couldn't start signing in to ${name}`, { error }),
                },
              )
            }
          />
        ))}
    </ul>
  );
};

type DefaultModelProps = SettingsGroupProps &
  Pick<ModelLoginStatus, 'providers' | 'models' | 'piDefault'>;

const DefaultModel: FC<DefaultModelProps> = ({
  value,
  onChange,
  disabled,
  providers,
  models,
  piDefault,
}) => {
  const chosen = { ...value, ...implicitModel(value, { providers, piDefault }) };

  const selected = models.find(
    (model) => model.provider === chosen.provider && model.id === chosen.model,
  );

  return (
    <section className="setup-section" aria-labelledby="setup-default-model">
      <h2 id="setup-default-model">New tasks start on</h2>
      <div className="settings-model-controls">
        <div className="settings-model-default">
          <span className="settings-model-label" data-setting-label>
            Default model
          </span>
          <ModelPicker
            context="defaults"
            models={models}
            selected={selected}
            isDisabled={disabled}
            onChange={(model) =>
              onChange({
                provider: model.provider,
                model: model.id,
                thinkingLevel:
                  model.thinkingLevels.length && value.thinkingLevel
                    ? chooseThinkingLevel(model.thinkingLevels, value.thinkingLevel)
                    : value.thinkingLevel,
              })
            }
          />
        </div>
        <ThinkingSelect
          value={value}
          onChange={onChange}
          disabled={disabled}
          registered={selected}
        />
      </div>
    </section>
  );
};

const CLAUDE_CODE = 'claude-code';
const CLAUDE_LOGIN = 'claude auth login';

const ClaudeCodeSteps: FC<{ ready: boolean }> = ({ ready }) =>
  ready ? (
    <p className="setup-muted">
      You're signed in to Claude Code, so its models are in the list above.
    </p>
  ) : (
    <ol className="setup-login-steps">
      <li>
        <span>Install Claude Code, if you haven't.</span>
      </li>
      <li>
        <span>Sign in with your Claude plan.</span>
        <span className="setup-command">
          <code>{CLAUDE_LOGIN}</code>
          <IconButton label="Copy command" onPress={() => copy(CLAUDE_LOGIN)}>
            <Copy size={14} />
          </IconButton>
        </span>
      </li>
      <li>
        <span>Come back here. Claude Code shows as signed in, with its models.</span>
      </li>
    </ol>
  );

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

const keyedProviders = (providers: ModelProvider[]) => {
  const names = providers.filter((provider) => provider.apiKey).map((provider) => provider.name);

  if (!names.length) return 'No provider here takes an API key.';

  if (names.length > 3) return `For ${names.slice(0, 3).join(', ')} and ${names.length - 3} more.`;

  return `For ${LIST.format(names)}.`;
};

export const ModelsStep: FC<SettingsGroupProps> = (group) => {
  const logins = useModelLogins();
  const login = logins.data?.login;
  const providers = logins.data?.providers ?? [];
  const models = logins.data?.models ?? [];
  const waiting = login?.status === 'waiting';
  const name = providers.find((provider) => provider.id === login?.provider)?.name;

  if (logins.isPending) return <Loading label="Checking model sign-ins" rows={3} />;

  return (
    <>
      {logins.error && <QueryErrorNotice query={logins} />}
      <ProviderList providers={providers} waiting={waiting} />
      {login && <LoginPanel login={login} name={name ?? login.provider} />}
      {models.length > 0 && (
        <DefaultModel
          {...group}
          providers={providers}
          models={models}
          piDefault={logins.data?.piDefault}
        />
      )}
      <div className="setup-options">
        <SetupOption
          icon={ClaudeIcon}
          title="Use your Claude subscription"
          description="Visor uses Claude Code's own sign-in, so there's nothing else to install."
        >
          <ClaudeCodeSteps
            ready={providers.some(
              ({ id, defaultModel }) => id === CLAUDE_CODE && Boolean(defaultModel),
            )}
          />
        </SetupOption>
        <SetupOption icon={KeyRound} title="Use an API key" description={keyedProviders(providers)}>
          <ApiKeyStart providers={providers} waiting={waiting} />
        </SetupOption>
      </div>
    </>
  );
};
