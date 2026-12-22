import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useBrowse } from '@visor/cli-shared/chat/backend/useBrowse';
import { getVersionBumpLabel } from '@visor/cli-shared/features/packages/api';
import { PACKAGES_KEY } from '@visor/cli-shared/features/packages/packages';
import type { PackageDetail, PackageStatus } from '@visor/cli-shared/features/packages/packages';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';

import { useStartJob } from '../job/job';
import { ReleaseNotes } from './ReleaseNotes';

const useAskUpgrade = ({ name, current, type }: PackageStatus) => {
  const { tools } = useApp();
  const queries = useQueryClient();
  const start = useStartJob();

  const upgrade = (version: string) =>
    start({
      label: `Upgrade to ${name} ${version}`,
      doing: 'Installing',
      work: async () => {
        const { ok, output } = await tools.upgrade(name, version, type === 'devDep');

        queries.removeQueries({ queryKey: PACKAGES_KEY });

        return ok ? { ok, data: undefined } : { ok, error: output.trim() };
      },
    });

  return (version: string) =>
    showPopup(
      <Ask
        title={`Upgrade ${name} to ${version}?`}
        body={`You have ${current}. This changes package.json, where it is a ${type === 'devDep' ? 'dev dependency' : 'dependency'}, and installs it.`}
        yes="Upgrade"
        onYes={() => void upgrade(version)}
      />,
    );
};

type VersionListProps = { pkg: PackageStatus; onLeave: () => void };

const showVersions = (props: VersionListProps) => showPopup(<VersionList {...props} />);

type VersionsProps = VersionListProps & { detail: PackageDetail };

const showNotes = ({ pkg, detail, onLeave }: VersionsProps) =>
  showPopup(
    <ReleaseNotes name={pkg.name} detail={detail} onBack={() => showVersions({ pkg, onLeave })} />,
  );

const Versions = ({ pkg, detail, onLeave }: VersionsProps) => {
  const { name, current } = pkg;
  const { versions, metadata } = detail;
  const browse = useBrowse();
  const ask = useAskUpgrade(pkg);

  return (
    <Picker
      title={`Upgrade ${name}`}
      about={versions.length ? `You have ${current}` : `${current} is the newest version`}
      initial={versions[0]}
      items={[
        {
          id: 'notes',
          label: 'Release notes',
          group: 'What changed',
          run: () => showNotes({ pkg, detail, onLeave }),
        },
        {
          id: 'npmx',
          label: 'Open on npmx',
          group: 'What changed',
          run: () => browse(metadata.npmUrl),
        },
        ...versions.map((version) => ({
          id: version,
          label: version,
          detail: getVersionBumpLabel(current, version),
          group: 'Newer versions',
          run: () => ask(version),
        })),
      ]}
      empty=""
      onLeave={onLeave}
    />
  );
};

export const VersionList = ({ pkg, onLeave }: VersionListProps) => {
  const { tools } = useApp();

  const { data, error } = useQuery({
    queryKey: [...PACKAGES_KEY, pkg.name, pkg.current],
    queryFn: () => tools.packageDetail(pkg),
  });

  return data ? (
    <Versions pkg={pkg} detail={data} onLeave={onLeave} />
  ) : (
    <Picker
      title={`Upgrade ${pkg.name}`}
      items={[]}
      empty={error?.message ?? 'Reading its versions...'}
      onLeave={onLeave}
    />
  );
};
