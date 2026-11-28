import type { SkillCheck } from '@visor/shared/setup';
import { Loading } from '@visor/ui/ui';
import { Check, CircleCheck } from 'lucide-react';
import type { FC } from 'react';
import { Checkbox, Meter } from 'react-aria-components';

import { useSkillChecks } from './api';
import type { StepProps } from './steps';
import '~/web/settings/assets/checkbox.css';
import '~/web/settings/assets/settings.css';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

// A skill's description opens with what it does; the rest tells agents when to use it.
const summary = (description: string) => /^.+?[.!?](?=\s|$)/s.exec(description)?.[0] ?? description;

const SkillText: FC<{ skill: SkillCheck }> = ({ skill }) => (
  <span className="setup-row-text">
    <strong className="mono">{skill.name}</strong>
    <span className="setup-muted setup-skill-summary">{summary(skill.description)}</span>
  </span>
);

type SkillRowProps = {
  skill: SkillCheck;
  checked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
};

const SkillRow: FC<SkillRowProps> = ({ skill, checked, disabled, onToggle }) =>
  skill.installed ? (
    <li className="setup-row setup-skill" data-tone="ready">
      <CircleCheck size={20} aria-label="Installed" />
      <SkillText skill={skill} />
    </li>
  ) : (
    <li className="setup-row setup-skill" data-tone="optional">
      <Checkbox
        className="settings-checkbox setup-skill-choice"
        isSelected={checked}
        isDisabled={disabled}
        onChange={onToggle}
      >
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} />
        </span>
        <SkillText skill={skill} />
      </Checkbox>
    </li>
  );

const declineList = (declined: string[] | undefined, name: string, checked: boolean) => {
  const next = checked
    ? (declined ?? []).filter((item) => item !== name)
    : [...(declined ?? []), name];

  return next.length ? next : undefined;
};

type SkillsMeterProps = { skills: SkillCheck[]; declined: string[] | undefined };

const SkillsMeter: FC<SkillsMeterProps> = ({ skills, declined }) => {
  const installed = skills.filter((skill) => skill.installed).length;

  const chosen = skills.filter(
    (skill) => !skill.installed && !declined?.includes(skill.name),
  ).length;

  return (
    <div className="setup-summary-bar">
      <Meter
        className="setup-meter"
        aria-label="Installed skills"
        value={installed}
        minValue={0}
        maxValue={skills.length}
        valueLabel={`${installed} of ${skills.length} installed`}
      >
        {({ percentage }) => <span style={{ width: `${percentage}%` }} />}
      </Meter>
      <span role="status">
        {installed} of {skills.length} installed
        {chosen > 0 && `, ${chosen} to install`}
      </span>
    </div>
  );
};

/**
 * The skills Visor's stages lean on, each checked unless the owner unchecked it before. Continuing
 * installs the checked ones into the owner's own skills folder.
 */
export const SkillsStep: FC<StepProps> = ({ value, onChange, disabled }) => {
  const checks = useSkillChecks();
  const skills = checks.data?.skills ?? [];

  if (checks.data && skills.length === 0)
    return (
      <p className="setup-banner">
        <CircleCheck size={18} aria-hidden="true" />
        Visor uses the skills in <code>{checks.data.folder}</code>. This copy has none to add.
      </p>
    );

  return (
    <>
      {checks.data && <SkillsMeter skills={skills} declined={value.declinedSkills} />}
      {checks.isPending && <Loading label="Checking skills" rows={4} />}
      {checks.error && <QueryErrorNotice query={checks} />}
      {checks.data && (
        <ul className="setup-rows setup-skills">
          {skills.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              checked={!value.declinedSkills?.includes(skill.name)}
              disabled={disabled}
              onToggle={(checked) =>
                onChange({ declinedSkills: declineList(value.declinedSkills, skill.name, checked) })
              }
            />
          ))}
        </ul>
      )}
      {checks.data && skills.length > 0 && (
        <p className="setup-footnote">
          Continue installs the checked skills into <code>{checks.data.folder}</code>. A skill you
          already have stays as it is.
        </p>
      )}
    </>
  );
};
