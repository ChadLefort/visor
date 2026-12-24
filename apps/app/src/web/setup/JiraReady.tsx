import { linkedProjectKeys } from '@visor/shared/jira/jira-panel';
import { JIRA_SETUP_COPY, jiraReady } from '@visor/shared/jira/jira-setup';
import { Check } from 'lucide-react';
import type { FC } from 'react';

import '~/web/settings/assets/jira-settings.css';
import '~/web/settings/assets/settings.css';
import { SettingSwitch } from '~/web/settings/SettingSwitch';

import type { StepProps } from './step-props';

// Unlike Settings' switch, this one only edits setup's draft, which saves with the step.
const IntakeSwitch: FC<StepProps & { about: string }> = ({ value, onChange, disabled, about }) => (
  <SettingSwitch
    label={JIRA_SETUP_COPY.intake}
    description={about}
    isSelected={value.jiraEnabled}
    isDisabled={disabled}
    onChange={(jiraEnabled) => onChange({ jiraEnabled })}
  />
);

export const JiraReady: FC<StepProps> = (props) => {
  const board = props.value.jiraBoard;
  const ready = jiraReady(board);

  return (
    <>
      <ul className="setup-jira-ready">
        <li>
          <Check size={16} aria-hidden="true" />
          {ready.waiting}
        </li>
        {ready.move && (
          <li>
            <Check size={16} aria-hidden="true" />
            {ready.move}
          </li>
        )}
        <li>
          <Check size={16} aria-hidden="true" />
          <span>
            <span className="setup-jira-keys">
              {linkedProjectKeys([board]).map((key) => (
                <span key={key} className="jira-key mono">
                  {key}
                </span>
              ))}
            </span>{' '}
            keys in branches and pull request titles link their tickets
          </span>
        </li>
      </ul>
      {ready.intake && <IntakeSwitch {...props} about={ready.intake} />}
    </>
  );
};
