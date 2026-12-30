import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SkillInfo } from '@visor/shared/tools/capabilities';
import { Switch } from '@visor/ui/controls/Switch';
import { toast } from '@visor/ui/toasts/toast';
import type { FC } from 'react';

import { capabilitiesOptions, setSkillSlashOnly } from '../data';

export const SkillSlashOnly: FC<{ skill: SkillInfo }> = ({ skill }) => {
  const client = useQueryClient();

  const change = useMutation({
    mutationFn: (slashOnly: boolean) => setSkillSlashOnly(skill.name, slashOnly),
    onSuccess: (capabilities) => client.setQueryData(capabilitiesOptions.queryKey, capabilities),
    onError: (error) => toast.error(`Couldn't change the ${skill.name} skill`, { error }),
  });

  return (
    <>
      <Switch
        aria-label={`${skill.name} on slash command only`}
        isSelected={skill.manualOnly}
        isDisabled={change.isPending}
        onChange={(slashOnly) => change.mutate(slashOnly)}
      >
        <span aria-hidden="true">{skill.manualOnly ? 'On' : 'Off'}</span>
      </Switch>
      <p className="capability-fact-note">
        Changes the skill's own file, so every tool that reads it follows.
      </p>
    </>
  );
};
