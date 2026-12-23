import { freshWorkspace } from '../env-tools/fresh';
import { upgradePackage } from '../packages/api';
import { readPackageDetail, readPackages } from '../packages/packages';
import { freePort, readPorts } from '../ports/ports';

export const toolsClient = {
  ports: readPorts,
  freePort,
  fresh: freshWorkspace,
  packages: readPackages,
  packageDetail: readPackageDetail,
  upgrade: upgradePackage,
};

export type ToolsClient = typeof toolsClient;
