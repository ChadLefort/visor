import type { SkillCheck } from './setup';

// A skill's description opens with what it does; the rest tells agents when to use it.
export const skillSummary = (description: string) =>
  /^.+?[.!?](?=\s|$)/s.exec(description)?.[0] ?? description;

export const declinedSkills = (
  declined: readonly string[] | undefined,
  name: string,
  checked: boolean,
) => {
  const others = (declined ?? []).filter((item) => item !== name);
  const next = checked ? others : [...others, name];

  return next.length ? next : undefined;
};

export const skillsToInstall = (skills: readonly SkillCheck[], declined: readonly string[] = []) =>
  skills.filter(({ name, installed }) => !installed && !declined.includes(name));

export const installedSkills = (skills: readonly SkillCheck[]) =>
  `${skills.filter(({ installed }) => installed).length} of ${skills.length} installed`;

export const SKILLS_FOLDER = {
  none: ['Visor uses the skills in ', '. This copy has none to add.'],
  install: [
    'Continue installs the checked skills into ',
    '. A skill you already have stays as it is.',
  ],
} as const;
