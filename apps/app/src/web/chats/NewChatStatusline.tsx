/* oxlint-disable react-doctor/only-export-components -- The agent hook sits beside the statusline that edits it. */
import { useQuery } from '@tanstack/react-query';
import { signedOut } from '@visor/shared/models/model-availability';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { errorText } from '@visor/ui/api';
import { KeyRound } from 'lucide-react';
import type { FC } from 'react';

import { useInComposerChips } from '~/web/conversation/composer/composer-chips';
import { useUnavailable } from '~/web/runs/model/availability';
import { FastToggle } from '~/web/runs/model/FastToggle';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { NoModelAccount } from '~/web/runs/model/NoModelAccount';
import { chatAgentOptions, useAvailableModelCatalog } from '~/web/runs/model/queries';
import { ThinkingPicker } from '~/web/runs/model/ThinkingPicker';
import { offeredModels, refusedInVm } from '~/web/runs/model/vm-models';
import { AccountLimits } from '~/web/runs/statusline/AccountLimits';
import { UsageRing } from '~/web/runs/statusline/RingPills';
import { RuntimeError } from '~/web/runs/statusline/RuntimeError';
import { StatuslineSkeleton } from '~/web/runs/statusline/StatuslineSkeleton';
import '~/web/runs/assets/statusline.css';

type NewChatStatuslineProps = {
  value?: AgentSettings;
  inVm: boolean;
  onChange: (settings: AgentSettings) => void;
};

const useChatAgentDefaults = (provider?: string, modelId?: string) =>
  useQuery({ ...chatAgentOptions(provider, modelId), refetchInterval: 30_000 });

export const useNewChatAgent = (value: AgentSettings | undefined, inVm: boolean) => {
  const catalog = useAvailableModelCatalog();
  const defaults = useChatAgentDefaults(value?.provider, value?.modelId);
  const settings = value ?? defaults.data?.settings;
  const { models = [], hidden = [] } = catalog.data ?? {};
  const { marks, unavailable } = useUnavailable(settings, catalog.data?.runnable);

  // The default can be a model the pickers leave out; a new chat still starts on it.
  const model = [...models, ...hidden].find(
    (option) => option.provider === settings?.provider && option.id === settings.modelId,
  );

  return {
    catalog,
    defaults,
    settings,
    model,
    ...offeredModels(catalog.data, inVm),
    marks,
    unavailable: refusedInVm(settings, inVm) ?? unavailable,
  };
};

export const NewChatStatusline: FC<NewChatStatuslineProps> = ({ value, inVm, onChange }) => {
  const { catalog, defaults, settings, models, hidden, model, marks, unavailable } =
    useNewChatAgent(value, inVm);

  // A query with no answer goes back to pending on each retry, so once one has failed, it keeps
  // saying so rather than flicking to its bones and back every refetch.
  const noDefault = !settings && defaults.isFetched && !defaults.isSuccess;
  const usage = defaults.data?.usage;
  const inChips = useInComposerChips();

  // Its bones hold the toolbar's middle, so the buttons beside it don't jump across as it lands.
  if (catalog.isPending || (!settings && !defaults.isFetched)) return <StatuslineSkeleton />;

  if (signedOut(catalog.data)) {
    return (
      <div className="runtime-statusline-container">
        <div className="runtime-error" role="note">
          <KeyRound className="runtime-error-icon" size={18} aria-hidden="true" />
          <p className="runtime-error-content">
            <NoModelAccount />
          </p>
        </div>
      </div>
    );
  }

  if (!models.length) return null;

  return (
    <div className="runtime-statusline-container">
      <div className="runtime-statusline" aria-label="Model for the new chat">
        <div className="runtime-group runtime-group-model" role="group" aria-label="Model">
          <ModelPicker
            models={models}
            hidden={hidden}
            selected={model}
            placeholder={noDefault ? 'Choose a model' : undefined}
            preferences={catalog.data?.preferences}
            unavailable={unavailable}
            marks={marks}
            isDisabled={catalog.isPending}
            onChange={(next) => {
              const chosen = settingsForModel(next, settings?.thinkingLevel ?? 'medium');

              if (chosen) onChange({ ...chosen, fast: settings?.fast });
            }}
          />
          {settings && model && (
            <>
              <ThinkingPicker
                levels={model.thinkingLevels}
                value={settings.thinkingLevel}
                isDisabled={model.thinkingLevels.length < 2}
                onChange={(thinkingLevel) => onChange({ ...settings, thinkingLevel })}
              />
              {model.fast && (
                <FastToggle
                  isSelected={settings.fast === true}
                  onChange={(fast) => onChange({ ...settings, fast })}
                />
              )}
              {inChips ? <UsageRing usage={usage} /> : <AccountLimits usage={usage} />}
            </>
          )}
        </div>
      </div>
      {noDefault && (
        <RuntimeError
          title="No default model"
          description="Choose a model for this chat."
          message={errorText(defaults.error)}
        />
      )}
    </div>
  );
};
