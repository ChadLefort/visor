import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FileInVm, ProjectFileList, VmProject } from '@visor/shared/projects/project-files';
import type { ProjectSetup } from '@visor/shared/projects/projects';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversations } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

import { vms, VMS_KEY } from './hooks';

export const pickedIn = ({ files }: ProjectFileList) =>
  files.flatMap(({ path, picked }) => (picked ? [path] : []));

const projectFilesKey = (path: string) => ['project-files', path] as const;

export const projectFilesOptions = (path: string) =>
  queryOptions({
    queryKey: projectFilesKey(path),
    queryFn: ({ signal }) =>
      call(conversations.projects.files.$get({ query: { path } }, { init: { signal } })),
  });

export const useSetUpProject = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: ProjectSetup) => call(conversations.projects.setup.$post({ json: input })),
    onSuccess: (_done, { path }) =>
      Promise.all([
        refreshDashboard(client),
        client.invalidateQueries({ queryKey: VMS_KEY }),
        client.invalidateQueries({ queryKey: projectFilesOptions(path).queryKey }),
      ]),
  });
};

const filesInVmOptions = (place: VmProject) =>
  queryOptions({
    queryKey: [...VMS_KEY, 'files', place],
    queryFn: ({ signal }) => call(vms.files.$get({ query: place }, { init: { signal } })),
  });

export const useFilesInVm = (place: VmProject) => useQuery(filesInVmOptions(place));

export const bothVersionsOptions = (place: VmProject, file: FileInVm) =>
  queryOptions({
    queryKey: [...VMS_KEY, 'both-versions', place, file],
    queryFn: ({ signal }) =>
      call(vms.files.both.$get({ query: { ...place, ...file } }, { init: { signal } })),
    gcTime: 0,
  });

type Keeping = { file: FileInVm; whose: 'use-vms' | 'use-mine' };

export const useOneVersion = (place: VmProject) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: ({ file, whose }: Keeping) =>
      call(vms.files[whose].$post({ json: { ...place, ...file } })),
    onSuccess: (now) => client.setQueryData(filesInVmOptions(place).queryKey, now),
    onError: (error, { file: { path } }) =>
      toast.error(
        VM_WORDS.files.failed.replace('{path}', () => path),
        { error },
      ),
  });
};
