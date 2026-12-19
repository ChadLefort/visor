import { PROJECT_INSTRUCTIONS_RANGE } from '@visor/shared/agents/project-instructions';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { FC } from 'react';
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components';

import { BudgetSlider } from '../BudgetSlider';
import { showSetting, usePendingSettings, useSettingChanges } from '../setting-changes';

type ProjectInstructionsLimitProps = { settings: SettingsValues; disabled: boolean };

const LABEL = 'Project instructions length, per file';

export const ProjectInstructionsLimit: FC<ProjectInstructionsLimitProps> = ({
  settings,
  disabled,
}) => {
  const changes = useSettingChanges();

  const shown = showSetting(
    settings.projectInstructionsLimit,
    'projectInstructionsLimit',
    usePendingSettings(),
  );

  const saved = typeof shown === 'number' ? shown : undefined;
  const value = saved ?? PROJECT_INSTRUCTIONS_RANGE.default;

  return (
    <DialogTrigger>
      <Button
        className="button button-quiet instructions-limit-trigger"
        data-setting-id="projectInstructionsLimit"
        isDisabled={disabled}
      >
        Project files load up to {value.toLocaleString()} characters
      </Button>
      <Popover className="popover instructions-limit-popover" placement="bottom end">
        <Dialog className="instructions-limit" aria-label={LABEL}>
          <p className="settings-section-description">
            How much of each project's AGENTS.md or CLAUDE.md Visor reads into a prompt. Longer
            files are cut at this length; the files themselves never change.
          </p>
          <BudgetSlider
            id="projectInstructionsLimit.slider"
            label={LABEL}
            saved={saved}
            fallback={PROJECT_INSTRUCTIONS_RANGE.default}
            fallbackName="Default"
            reset="Reset to default"
            range={PROJECT_INSTRUCTIONS_RANGE}
            disabled={disabled}
            onChange={(next) =>
              changes.set(
                'projectInstructionsLimit',
                next,
                'change the project instructions length',
              )
            }
          />
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
};
