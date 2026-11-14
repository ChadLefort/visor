import { boardStatuses, orList } from '@visor/shared/jira-panel';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { UnitNumberField } from '@visor/ui/UnitNumberField';
import { type FC, useState } from 'react';
import { Label, Radio, RadioGroup, Switch, Text } from 'react-aria-components';

import { useDashboardPart } from '@/web/data/dashboard';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

type SwitchProps = Pick<SettingsGroupProps, 'value' | 'disabled'>;

const JIRA_INTAKE = 'Start assigned Jira tickets automatically';

// Agents start work on their own once it's on, so turning it on asks first; off saves at once.
const JiraIntakeSwitch: FC<SwitchProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();
  const [asking, setAsking] = useState(false);
  const statuses = orList(boardStatuses(value.jiraBoard, 'building'));
  const turn = (on: boolean) => changes.set('jiraEnabled', on, turnFailure(on, 'Jira intake'));

  return (
    <>
      <Switch
        className="switch"
        name="jiraEnabled"
        data-setting-id="jiraEnabled"
        isSelected={value.jiraEnabled}
        onChange={(on) => (on ? setAsking(true) : turn(false))}
        isDisabled={disabled}
        data-setting-field
      >
        <span className="settings-switch-label" data-setting-label>
          <strong>{JIRA_INTAKE}</strong>
          <span>
            New tickets assigned to you in {statuses} start on their own, except sub-tasks and
            epics.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </Switch>
      <ConfirmDialog
        isOpen={asking}
        onOpenChange={setAsking}
        title={`${JIRA_INTAKE}?`}
        confirmLabel="Turn on"
        pendingLabel="Turning on..."
        pending={false}
        tone="primary"
        onConfirm={() => {
          setAsking(false);
          turn(true);
        }}
      >
        <p>
          Once Visor&apos;s backend restarts, agents start work on new tickets assigned to you in{' '}
          {statuses} without asking.
        </p>
      </ConfirmDialog>
    </>
  );
};

export const WorkflowSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => {
  // Like the Jira view, only once a Jira token is set; a switch already on stays to turn off.
  const jira =
    Boolean(useDashboardPart((dashboard) => dashboard.jira.panel).data) || value.jiraEnabled;

  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section">
      <legend>Workflow</legend>
      <p className="settings-section-description">
        Visor never merges a pull request or pushes the default branch. In Jira it only moves a
        ticket, in the stages Workflow stages allows.
      </p>
      {/* A pick of two, which saves the moment it's made, like the switches. */}
      <DefaultModeField
        value={value}
        onChange={({ workflowDefaultMode: mode }) => {
          if (mode) changes.set('workflowDefaultMode', mode, `start new tasks in ${mode} mode`);
        }}
        disabled={disabled}
      />
      {jira && <JiraIntakeSwitch value={value} disabled={disabled} />}
      {value.jiraEnabled && (
        <UnitNumberField
          className="settings-narrow"
          label="Check Jira every"
          unit={{ one: 'second', other: 'seconds' }}
          name="jiraIntervalMs"
          data-setting-id="jiraIntervalMs"
          value={value.jiraIntervalMs / 1000}
          onChange={(seconds) => onChange({ jiraIntervalMs: Math.round(seconds * 1000) })}
          isRequired
          isDisabled={disabled}
          minValue={15}
          maxValue={86400}
          step={1}
          formatOptions={{ useGrouping: false }}
          data-setting-field
        />
      )}
      <PauseSwitch value={value} disabled={disabled} />
      <SpendCapField value={value} onChange={onChange} disabled={disabled} />
      <ChatCleanupFields value={value} onChange={onChange} disabled={disabled} />
    </fieldset>
  );
};

// Scheduled crons and heartbeat checks skip while paused or over the cap; Run now still runs.
const PauseSwitch: FC<SwitchProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <Switch
      className="switch"
      name="automaticRunsPaused"
      data-setting-id="automaticRunsPaused"
      isSelected={value.automaticRunsPaused === true}
      onChange={(paused) =>
        changes.set(
          'automaticRunsPaused',
          paused || undefined,
          paused ? 'pause automatic runs' : 'resume automatic runs',
        )
      }
      isDisabled={disabled}
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>Pause automatic runs</strong>
        <span>Scheduled crons and heartbeat checks skip. Run now and Check now still work.</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

const SpendCapField: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <UnitNumberField
    className="settings-narrow"
    label="Daily spend cap for automatic runs"
    description="Once today’s cron and heartbeat chats cost this much, scheduled runs skip until tomorrow."
    placeholder="No cap"
    name="automaticSpendCap"
    data-setting-id="automaticSpendCap"
    value={value.automaticSpendCap ?? Number.NaN}
    onChange={(cap) => onChange({ automaticSpendCap: Number.isNaN(cap) ? undefined : cap })}
    isDisabled={disabled}
    minValue={0.01}
    maxValue={10_000}
    step={0.01}
    formatOptions={{ style: 'currency', currency: 'USD' }}
    data-setting-field
  />
);

type RetentionFieldProps = {
  name: 'botChatRetentionDays' | 'projectChatRetentionDays';
  label: string;
  description: string;
} & SettingsGroupProps;

const RetentionField: FC<RetentionFieldProps> = ({ name, label, description, ...group }) => (
  <UnitNumberField
    label={label}
    unit={{ one: 'day', other: 'days' }}
    description={description}
    name={name}
    data-setting-id={name}
    value={group.value[name]}
    onChange={(days) => {
      if (!Number.isNaN(days)) group.onChange({ [name]: days });
    }}
    isRequired
    isDisabled={group.disabled}
    minValue={0}
    maxValue={3650}
    step={1}
    formatOptions={{ useGrouping: false }}
    data-setting-field
    steppers
  />
);

// Old chats are removed a while after their last message; tickets and Kanban tasks never are.
const ChatCleanupFields: FC<SettingsGroupProps> = (group) => (
  <div className="settings-row">
    <RetentionField
      {...group}
      name="botChatRetentionDays"
      label="Keep bot chats"
      description="Crons, Discord and voice. 0 keeps them."
    />
    <RetentionField
      {...group}
      name="projectChatRetentionDays"
      label="Keep project chats"
      description="Busy or unsaved chats stay. 0 keeps them."
    />
  </div>
);

export const DefaultModeField: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <RadioGroup
    className="field"
    name="workflowDefaultMode"
    data-setting-id="workflowDefaultMode"
    value={value.workflowDefaultMode}
    orientation="horizontal"
    isDisabled={disabled}
    onChange={(workflowDefaultMode) => {
      if (workflowDefaultMode === 'manual' || workflowDefaultMode === 'auto')
        onChange({ workflowDefaultMode });
    }}
    data-setting-field
  >
    <Label>Default mode for new tasks</Label>
    <div className="segmented">
      <Radio className="segment" value="manual">
        Manual
      </Radio>
      <Radio className="segment" value="auto">
        Auto
      </Radio>
    </div>
    <Text slot="description">
      Manual pauses after each stage. Auto keeps going until Visor needs you.
    </Text>
  </RadioGroup>
);
