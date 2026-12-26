import { homedir } from 'node:os';

import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useProjects } from '@visor/cli-shared/chat/backend/live';
import { DirectoryPicker } from '@visor/cli-shared/chat/start/DirectoryPicker';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import { usePageStore } from '@visor/cli-shared/page/store';
import { closePopup, showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { abbreviateHome } from '@visor/shared/profile/paths.node';
import { repositoryName } from '@visor/shared/projects/project-groups';
import * as z from 'zod/mini';

import { REPOSITORY_HERE_KEY } from '../client/query-keys';
import type { StepProps } from '../flow/useSetupFlow';
import { StepPage } from '../frame/StepPage';

const FoundSchema = z.array(z.object({ path: z.string(), name: z.string() }));

type Found = z.infer<typeof FoundSchema>;

type FoundRepositoriesProps = {
  folder: string;
  found: Found;
  onAdd: (paths: string[]) => void;
};

const FoundRepositories = ({ folder, found, onAdd }: FoundRepositoriesProps) => (
  <Picker
    title={`Repositories in ${folder}`}
    items={[
      {
        id: 'all',
        label: `Add all ${found.length}`,
        run: () => onAdd(found.map(({ path }) => path)),
      },
      ...found.map(({ path, name }) => ({
        id: path,
        label: name,
        detail: abbreviateHome(path, homedir()),
        run: () => onAdd([path]),
      })),
    ]}
    empty=""
  />
);

const useAdding = (known: ReadonlySet<string>) => {
  const { chats } = useApp();
  const run = useRun();
  const { toast } = useToast();
  const { pick } = usePageStore().getState();

  const add = (paths: string[]) =>
    run(async () => {
      await chats.post(API_PATHS.projects, { paths }, z.unknown());
      pick('projects', 'continue');
    });

  const look = (folder: string, label: string) =>
    run(async () => {
      const all = await chats.get(
        withQuery(API_PATHS.projectRepositories, { folder }),
        FoundSchema,
      );

      const found = all.filter(({ path }) => !known.has(path));
      const [only] = found;

      closePopup();

      if (!only) toast(`No new Git repository in ${label}`, 'info');
      else if (found.length === 1) add([only.path]);
      else showPopup(<FoundRepositories folder={label} found={found} onAdd={add} />);
    });

  const choose = () =>
    showPopup(
      <DirectoryPicker onPick={({ path, label }) => look(path, label)} onLeave={closePopup} />,
    );

  return { add, choose };
};

export const ProjectsStep = ({ flow }: StepProps) => {
  const hex = useHex();
  const { setup } = useApp();
  const projects = useProjects();
  const known = new Set(projects.map(({ path }) => path));
  const { add, choose } = useAdding(known);

  const { data: here } = useQuery({
    queryKey: REPOSITORY_HERE_KEY,
    queryFn: async () => (await setup.repositoryHere()) ?? null,
    staleTime: Infinity,
  });

  const offered = here && !known.has(here) ? here : undefined;

  return (
    <StepPage
      flow={flow}
      start={projects.length ? undefined : offered ? 'here' : 'other'}
      rows={[
        ...projects.map(({ path, name }) => ({
          id: path,
          start: (
            <RowName
              icon={icons.checkmark}
              color={hex.success}
              label={name}
              rest={abbreviateHome(path, homedir())}
            />
          ),
        })),
        ...(offered
          ? [
              {
                id: 'here',
                gap: projects.length ? 1 : 0,
                does: 'Add',
                start: (
                  <RowName
                    icon={icons.plus}
                    color={hex.primary}
                    label={`Add ${repositoryName(offered)}`}
                    rest="The directory you started visor in"
                  />
                ),
                run: () => add([offered]),
              },
            ]
          : []),
        {
          id: 'other',
          does: 'Choose',
          start: (
            <RowName
              icon={icons.folder}
              color={hex.blue}
              label={projects.length ? 'Add another directory' : 'Add a directory'}
              rest="A repository, or one that holds several"
            />
          ),
          run: choose,
        },
      ]}
    />
  );
};
