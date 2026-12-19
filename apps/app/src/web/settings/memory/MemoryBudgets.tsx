import {
  MEMORY_BUDGET_DEFAULTS,
  MEMORY_BUDGET_RANGE,
  MEMORY_BUDGET_SETTINGS,
  MEMORY_ENTRY_DEFAULT,
  MEMORY_ENTRY_RANGE,
  MEMORY_ENTRY_SETTING,
  MEMORY_WORDS,
} from '@visor/shared/agents/memory';
import type { MemoryBudget } from '@visor/shared/agents/memory';
import type { SettingId, SettingsValues } from '@visor/shared/settings/settings';
import type { FC } from 'react';

import { BudgetSlider } from '../BudgetSlider';
import { showSetting, usePendingSettings, useSettingChanges } from '../setting-changes';

const ORDER: MemoryBudget[] = ['user', 'memory', 'project', 'soul'];

type MemoryBudgetsProps = { settings: SettingsValues; disabled: boolean };

export const MemoryBudgets: FC<MemoryBudgetsProps> = ({ settings, disabled }) => {
  const changes = useSettingChanges();
  const pending = usePendingSettings();

  const saved = (key: SettingId) => {
    const shown = showSetting(settings[key], key, pending);

    return typeof shown === 'number' ? shown : undefined;
  };

  return (
    <fieldset
      className="settings-section memory-card memory-budgets"
      data-setting-id="memory.budgets"
    >
      <legend>{MEMORY_WORDS.budgetTitle}</legend>
      <p className="settings-section-description">{MEMORY_WORDS.budgetAbout}</p>
      {ORDER.map((budget) => {
        const key = MEMORY_BUDGET_SETTINGS[budget];
        const label = MEMORY_WORDS.budgets[budget];

        return (
          <BudgetSlider
            key={budget}
            id={`memory.budgets.${budget}`}
            label={label}
            saved={saved(key)}
            fallback={MEMORY_BUDGET_DEFAULTS[budget]}
            fallbackName="Default"
            reset="Reset to default"
            range={MEMORY_BUDGET_RANGE}
            disabled={disabled}
            onChange={(value) => changes.set(key, value, `change the ${label} budget`)}
          />
        );
      })}
      <BudgetSlider
        id="memory.budgets.entry"
        label={MEMORY_WORDS.entryLength}
        saved={saved(MEMORY_ENTRY_SETTING)}
        fallback={MEMORY_ENTRY_DEFAULT}
        fallbackName="Default"
        reset="Reset to default"
        range={MEMORY_ENTRY_RANGE}
        disabled={disabled}
        onChange={(value) =>
          changes.set(MEMORY_ENTRY_SETTING, value, 'change the longest memory entry')
        }
      />
    </fieldset>
  );
};
