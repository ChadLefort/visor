import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import { CLAUDE_CODE, CLAUDE_PLAN } from '@visor/shared/setup/provider-copy';
import type { ModelLoginStatus } from '@visor/shared/setup/setup';
import { IconButton } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { Loading } from '@visor/ui/feedback/ui';
import { ClaudeCodeIcon } from '@visor/ui/marks/BrandIcons';
import { Copy } from 'lucide-react';
import type { FC } from 'react';

import { ModelPicker } from '~/web/runs/model/ModelPicker';
import type { SettingsGroupProps } from '~/web/settings/draft';
import { useModelLogins } from '~/web/settings/model-logins/api';
import { ProviderPicker } from '~/web/settings/model-logins/ProviderPicker';
import { ThinkingSelect } from '~/web/settings/ModelSettings';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { SetupOption } from './SetupOption';
import '~/web/settings/assets/settings.css';

const copy = (text: string) => void copyText(text);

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
          <span className="settings-model-label">Default model</span>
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

const ClaudeCodeSteps: FC = () => (
  <ol className="setup-login-steps">
    <li>
      <span>{CLAUDE_PLAN.install}</span>
    </li>
    <li>
      <span>{CLAUDE_PLAN.signIn}</span>
      <span className="setup-command">
        <code>{CLAUDE_PLAN.command}</code>
        <IconButton label="Copy command" onPress={() => copy(CLAUDE_PLAN.command)}>
          <Copy size={14} />
        </IconButton>
      </span>
    </li>
    <li>
      <span>{CLAUDE_PLAN.after}</span>
    </li>
  </ol>
);

export const ModelsStep: FC<SettingsGroupProps> = (group) => {
  const logins = useModelLogins();
  const login = logins.data?.login;
  const providers = logins.data?.providers ?? [];
  const models = logins.data?.models ?? [];
  const claudeCodeReady = providers.some(({ id, configured }) => id === CLAUDE_CODE && configured);

  if (logins.isPending) return <Loading label="Checking model sign-ins" rows={3} />;

  return (
    <>
      {logins.error && <QueryErrorNotice query={logins} />}
      <ProviderPicker providers={providers} login={login} featured />
      {models.length > 0 && (
        <DefaultModel
          {...group}
          providers={providers}
          models={models}
          piDefault={logins.data?.piDefault}
        />
      )}
      <div className="setup-options">
        {!claudeCodeReady && (
          <SetupOption
            icon={ClaudeCodeIcon}
            title={CLAUDE_PLAN.title}
            description={CLAUDE_PLAN.about}
          >
            <ClaudeCodeSteps />
          </SetupOption>
        )}
      </div>
    </>
  );
};
