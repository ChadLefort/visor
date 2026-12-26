import { useProjects } from '@visor/cli-shared/chat/backend/live';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { closePopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { relinkedKey } from '@visor/shared/jira/jira-setup';

import { useSaveSettings, useSetupSettings } from '../flow/settings';

export const KeyProjects = ({ projectKey }: { projectKey: string }) => {
  const run = useRun();
  const save = useSaveSettings();
  const projects = useProjects();
  const links = useSetupSettings().data?.settings.jiraProjects ?? {};
  const linked = links[projectKey] ?? [];

  const turn = (path: string) => {
    const paths = linked.includes(path)
      ? linked.filter((each) => each !== path)
      : [...linked, path];

    run(() => save({ jiraProjects: relinkedKey(links, projectKey, paths) }));
  };

  return (
    <Picker
      title={`Projects for ${projectKey}`}
      about="A ticket starts in the first"
      searchable={false}
      items={projects.map(({ path, name }) => ({
        id: path,
        label: name,
        detail: path === linked[0] ? 'first' : undefined,
        current: linked.includes(path),
        run: () => turn(path),
      }))}
      empty="Add a project first, one step back."
      onLeave={closePopup}
    />
  );
};
