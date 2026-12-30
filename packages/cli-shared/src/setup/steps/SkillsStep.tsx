import { useApp } from '@visor/cli-shared/app/context';
import { useReadQuery } from '@visor/cli-shared/chat/backend/useRead';
import { attempt } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { SkillChecksSchema } from '@visor/shared/setup/setup';
import type { SkillCheck, SkillChecks } from '@visor/shared/setup/setup';
import {
  declinedSkills,
  installedSkills,
  SKILLS_FOLDER,
  skillsToInstall,
} from '@visor/shared/setup/skill-choice';
import { skillsOnward } from '@visor/shared/setup/steps';
import { summary } from '@visor/shared/tools/capabilities';
import * as z from 'zod/mini';

import { useReadAgain, useSaveSettings } from '../flow/settings';
import type { StepProps } from '../flow/useSetupFlow';
import { checkingRow, failedRow, saysRow } from '../frame/rows';
import { StepPage } from '../frame/StepPage';

export const useSkillChecks = () =>
  useReadQuery({ path: API_PATHS.setupSkills, schema: SkillChecksSchema });

type SkillNameProps = { skill: SkillCheck; checked: boolean };

const SkillName = ({ skill, checked }: SkillNameProps) => {
  const hex = useHex();
  const { name, description } = skill;

  return (
    <RowName
      icon={checked ? icons.checkmark : icons.circle}
      color={checked ? hex.success : hex.muted}
      label={name}
      rest={summary(description)}
    />
  );
};

const Installed = () => <text fg={useHex().muted}>Installed</text>;

const aboutFolder = ({ folder, skills }: SkillChecks) =>
  (skills.length ? SKILLS_FOLDER.install : SKILLS_FOLDER.none).join(folder);

export const SkillsStep = ({ flow }: StepProps) => {
  const { chats } = useApp();
  const save = useSaveSettings();
  const readAgain = useReadAgain();
  const { data, error } = useSkillChecks();
  const declined = flow.settings.declinedSkills;
  const skills = data?.skills ?? [];
  const chosen = skillsToInstall(skills, declined).map(({ name }) => name);

  const rows = skills.map((skill) => {
    const { name, installed } = skill;
    const checked = installed || !declined?.includes(name);

    return {
      id: name,
      start: <SkillName skill={skill} checked={checked} />,
      ...(installed
        ? { end: <Installed /> }
        : {
            does: checked ? 'Leave out' : 'Include',
            run: () =>
              attempt(() => save({ declinedSkills: declinedSkills(declined, name, !checked) })),
          }),
    };
  });

  return (
    <StepPage
      flow={flow}
      rows={[
        ...(error ? [failedRow(error)] : data ? [] : [checkingRow('Reading the skills')]),
        ...rows,
        ...(data ? [saysRow('folder', aboutFolder(data), rows.length ? 1 : 0)] : []),
      ]}
      onward={[
        {
          label: skillsOnward(chosen.length),
          rest: skills.length ? installedSkills(skills) : undefined,
          busy: chosen.length ? 'Installing...' : undefined,
          run: async () => {
            if (chosen.length) {
              await chats.post(API_PATHS.installSkills, { names: chosen }, z.unknown());
              await readAgain(API_PATHS.setupSkills);
            }

            flow.next();
          },
        },
        ...(chosen.length && flow.step?.skip
          ? [{ id: 'skip', label: flow.step.skip, run: flow.next }]
          : []),
      ]}
    />
  );
};
