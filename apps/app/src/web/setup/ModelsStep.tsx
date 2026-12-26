import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import type { ModelLoginStatus } from '@visor/shared/setup/setup';
import { Loading } from '@visor/ui/feedback/ui';
import type { FC } from 'react';

import { ModelPicker } from '~/web/runs/model/ModelPicker';
import type { SettingsGroupProps } from '~/web/settings/draft';
import { useModelLogins } from '~/web/settings/model-logins/api';
import { ProviderPicker } from '~/web/settings/model-logins/ProviderPicker';
import { ThinkingSelect } from '~/web/settings/ModelSettings';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import '~/web/settings/assets/settings.css';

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

export const ModelsStep: FC<SettingsGroupProps> = (group) => {
  const logins = useModelLogins();
  const login = logins.data?.login;
  const providers = logins.data?.providers ?? [];
  const models = logins.data?.models ?? [];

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
    </>
  );
};
