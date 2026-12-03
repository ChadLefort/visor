import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SkillInfo } from '@visor/shared/tools/capabilities';
import { toast } from '@visor/ui/toasts/toast';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { capabilitiesOptions, setSkillSlashOnly } from './data';

// oxlint-disable-next-line visor/comments
/**
 * Whether a skill runs on its slash command only. Unlike the list's switch, which is Visor's own,
 * this writes the skill's SKILL.md, so every tool that reads the skills directory follows it.
 */
export const SkillSlashOnly: FC<{ skill: SkillInfo }> = ({ skill }) => {
  const client = useQueryClient();

  const change = useMutation({
    retry: false,
    mutationFn: (slashOnly: boolean) => setSkillSlashOnly(skill.name, slashOnly),
    onSuccess: (capabilities) => client.setQueryData(capabilitiesOptions.queryKey, capabilities),
    onError: (error) => toast.error(`Couldn't change the ${skill.name} skill`, { error }),
  });

  return (
    <>
      <SwitchField
        aria-label={`${skill.name} on slash command only`}
        isSelected={skill.manualOnly}
        isDisabled={change.isPending}
        onChange={(slashOnly) => change.mutate(slashOnly)}
      >
        <SwitchButton className="switch">
          <span aria-hidden="true">{skill.manualOnly ? 'On' : 'Off'}</span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      <p className="capability-fact-note">
        Agents aren't offered it, and it runs when you run /skill:{skill.name}. This changes the
        skill's own file, so every tool that reads your skills directory follows it.
      </p>
    </>
  );
};
