import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { getVersionBumpLabel } from '@visor/cli-shared/features/packages/api';
import { PACKAGES_KEY } from '@visor/cli-shared/features/packages/packages';
import type { PackageStatus } from '@visor/cli-shared/features/packages/packages';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';

import { useStartJob } from '../job/job';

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
        onYes={() => upgrade(version)}
      />,
    );
};

type VersionListProps = {
  pkg: PackageStatus;
  versions: readonly string[];
  onLeave: () => void;
};

export const VersionList = ({ pkg, versions, onLeave }: VersionListProps) => {
  const { name, current } = pkg;
  const ask = useAskUpgrade(pkg);

  return (
    <Picker
      title={`Upgrade ${name}`}
      about={`You have ${current}`}
      items={versions.map((version) => ({
        id: version,
        label: version,
        detail: getVersionBumpLabel(current, version),
        run: () => ask(version),
      }))}
      empty="No version matches."
      onLeave={onLeave}
    />
  );
};
