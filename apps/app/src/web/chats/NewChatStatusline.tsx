/* oxlint-disable react-doctor/only-export-components -- The agent hook sits beside the statusline that edits it. */
import { useQuery } from '@tanstack/react-query';
import type { AgentSettings, ModelOption } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { Brain } from 'lucide-react';
import { type FC, useEffect } from 'react';

import { unavailableModel, useModelMarks } from '@/web/runs/model/availability';
import { FastToggle } from '@/web/runs/model/FastToggle';
import { ModelPicker } from '@/web/runs/model/ModelPicker';
import { chatAgentOptions, useAvailableModelCatalog } from '@/web/runs/model/queries';
import { settingsForModel } from '@/web/runs/model/runtime-model';
import { RuntimePicker } from '@/web/runs/model/RuntimePicker';
import { AccountLimits } from '@/web/runs/statusline/AccountLimits';
import { thinkingColor } from '@/web/runs/statusline/color';
import { RuntimeError } from '@/web/runs/statusline/RuntimeError';
import { StatuslineSkeleton } from '@/web/runs/statusline/StatuslineSkeleton';
import { rememberUsageWarning, warnsOf } from '@/web/runs/statusline/usage-warning';
import '@/web/runs/assets/statusline.css';

type NewChatStatuslineProps = {
  value?: AgentSettings;
  onChange: (settings: AgentSettings) => void;
};

const useChatAgentDefaults = (provider?: string) =>
  useQuery({ ...chatAgentOptions(provider), refetchInterval: 30_000 });

type ThinkingPickerProps = {
  model: ModelOption;
  settings: AgentSettings;
  onChange: (settings: AgentSettings) => void;
};

const ThinkingPicker: FC<ThinkingPickerProps> = ({ model, settings, onChange }) => (
  <RuntimePicker
    label="Thinking level"
    className="runtime-thinking"
    color={thinkingColor(settings.thinkingLevel)}
    icon={<Brain size={17} />}
    value={settings.thinkingLevel}
    displayValue={settings.thinkingLevel}
    options={model.thinkingLevels.map((level) => ({ id: level, label: level }))}
    isDisabled={model.thinkingLevels.length < 2}
    onChange={(key) => {
      const thinkingLevel = model.thinkingLevels.find((level) => level === key);

      if (thinkingLevel) onChange({ ...settings, thinkingLevel });
    }}
  />
);

export const useNewChatAgent = (value?: AgentSettings) => {
  const catalog = useAvailableModelCatalog();
  const defaults = useChatAgentDefaults(value?.provider);
  const settings = value ?? defaults.data?.settings;
  const models = catalog.data?.models ?? [];

  const model = models.find(
    (option) => option.provider === settings?.provider && option.id === settings.modelId,
  );

  return { catalog, defaults, settings, models, model };
};

// The model, thinking level and account limits a new chat starts with, before it has a conversation.
// Without a working default it still offers the other models, and says why there's no default.
export const NewChatStatusline: FC<NewChatStatuslineProps> = ({ value, onChange }) => {
  const { catalog, defaults, settings, models, model } = useNewChatAgent(value);
  const noDefault = !settings && Boolean(defaults.error);
  const marks = useModelMarks();
  const unavailable = unavailableModel(settings, marks, catalog.data?.runnable);
  const usage = defaults.data?.usage;
  const warns = usage ? warnsOf(usage) : undefined;

  // Kept for the next first paint, when the composer's skeleton opens for a warning it expects.
  useEffect(() => {
    if (warns !== undefined) rememberUsageWarning(warns);
  }, [warns]);

  // Its bones hold the toolbar's middle, so the buttons beside it don't jump across as it lands.
  if (catalog.isPending || (!settings && defaults.isPending)) return <StatuslineSkeleton />;

  if (!models.length) return null;

  return (
    <div className="runtime-statusline-container">
      <div className="runtime-statusline" aria-label="Model for the new chat">
        <div className="runtime-group runtime-group-model" role="group" aria-label="Model">
          <ModelPicker
            models={models}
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
              <ThinkingPicker model={model} settings={settings} onChange={onChange} />
              {model.fast && (
                <FastToggle
                  isSelected={settings.fast === true}
                  onChange={(fast) => onChange({ ...settings, fast })}
                />
              )}
              <AccountLimits usage={usage} unavailableReason="" />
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
