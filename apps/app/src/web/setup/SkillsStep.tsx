import type { SkillCheck } from '@visor/shared/setup/setup';
import {
  declinedSkills,
  installedSkills,
  SKILLS_FOLDER,
  skillsToInstall,
} from '@visor/shared/setup/skill-choice';
import { summary } from '@visor/shared/tools/capabilities';
import { SegmentedMeter } from '@visor/ui/feedback/SegmentedBar';
import { Loading } from '@visor/ui/feedback/ui';
import { Check, CircleCheck } from 'lucide-react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';

import { useSkillChecks } from './api';
import type { StepProps } from './step-props';
import '@visor/ui/controls/assets/checkbox.css';
import '~/web/settings/assets/settings.css';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

const SkillText: FC<{ skill: SkillCheck }> = ({ skill }) => (
  <span className="setup-row-text">
    <strong className="mono">{skill.name}</strong>
    <span className="setup-muted setup-skill-summary">
      {skill.error ?? summary(skill.description)}
    </span>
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
      <CheckboxField isSelected={checked} isDisabled={disabled} onChange={onToggle}>
        <CheckboxButton className="checkbox setup-skill-choice">
          <span className="checkbox-indicator" aria-hidden="true">
            <Check size={14} />
          </span>
          <SkillText skill={skill} />
        </CheckboxButton>
      </CheckboxField>
    </li>
  );

type SkillsMeterProps = { skills: SkillCheck[]; declined: string[] | undefined };

const SkillsMeter: FC<SkillsMeterProps> = ({ skills, declined }) => {
  const installed = skills.filter((skill) => skill.installed).length;

  const chosen = skillsToInstall(skills, declined).length;

  return (
    <div className="setup-summary-bar">
      <SegmentedMeter
        className="setup-meter"
        aria-label="Installed skills"
        value={installed}
        maxValue={skills.length}
        valueLabel={installedSkills(skills)}
        color="var(--accent)"
      />
      <span role="status">
        {installedSkills(skills)}
        {chosen > 0 && `, ${chosen} to install`}
      </span>
    </div>
  );
};

type WithFolderProps = { text: readonly [string, string]; folder: string };

const WithFolder: FC<WithFolderProps> = ({ text: [before, after], folder }) => (
  <span>
    {before}
    <code>{folder}</code>
    {after}
  </span>
);

export const SkillsStep: FC<StepProps> = ({ value, onChange, disabled }) => {
  const checks = useSkillChecks();
  const skills = checks.data?.skills ?? [];

  if (checks.data && skills.length === 0) {
    return (
      <p className="setup-banner">
        <CircleCheck size={18} aria-hidden="true" />
        <WithFolder text={SKILLS_FOLDER.none} folder={checks.data.folder} />
      </p>
    );
  }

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
                onChange({
                  declinedSkills: declinedSkills(value.declinedSkills, skill.name, checked),
                })
              }
            />
          ))}
        </ul>
      )}
      {checks.data && skills.length > 0 && (
        <p className="setup-footnote">
          <WithFolder text={SKILLS_FOLDER.install} folder={checks.data.folder} />
        </p>
      )}
    </>
  );
};
