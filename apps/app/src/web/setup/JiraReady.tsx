import { boardStatuses, linkedProjectKeys, orList } from '@visor/shared/jira-panel';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { Switch } from 'react-aria-components';

import '~/web/settings/assets/jira-settings.css';
import '~/web/settings/assets/settings.css';

import type { StepProps } from './steps';

// Unlike Settings' switch, this one only edits setup's draft, which saves with the step.
const IntakeSwitch: FC<StepProps & { building: string[] }> = ({
  value,
  onChange,
  disabled,
  building,
}) => (
  <Switch
    className="switch"
    name="jiraEnabled"
    isSelected={value.jiraEnabled}
    onChange={(jiraEnabled) => onChange({ jiraEnabled })}
    isDisabled={disabled}
  >
    <span className="settings-switch-label">
      <strong>Start assigned Jira tickets automatically</strong>
      <span>
        New tickets assigned to you in {orList(building)} start on their own, except sub-tasks and
        epics. Agents start work on them without asking.
      </span>
    </span>
    <span className="switch-track" aria-hidden="true" />
  </Switch>
);

/** The last of the Jira step's parts: what Visor does with the board. */
export const JiraReady: FC<StepProps> = (props) => {
  const board = props.value.jiraBoard;
  const building = boardStatuses(board, 'building');
  const testing = boardStatuses(board, 'testing');

  return (
    <>
      <ul className="setup-jira-ready">
        <li>
          <Check size={16} aria-hidden="true" />
          {building.length
            ? `Your assigned tickets in ${orList(building)} wait in the sidebar, ready to start`
            : 'No column is Building yet, so Jira intake has nowhere to start tickets'}
        </li>
        {testing[0] && (
          <li>
            <Check size={16} aria-hidden="true" />
            Needs you asks you to move approved work to {testing[0]}
          </li>
        )}
        <li>
          <Check size={16} aria-hidden="true" />
          <span>
            {/* As Settings, Jira shows them. */}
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
      {building.length > 0 && <IntakeSwitch {...props} building={building} />}
    </>
  );
};
