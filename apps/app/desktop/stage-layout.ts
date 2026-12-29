export const STAGE = 'desktop-stage';
export const BUILD = 'desktop-build';
export const ARTIFACTS = 'desktop-artifacts';
export const RELEASE = 'desktop-release';
export const PAYLOAD = 'payload';

export const STAGED = {
  server: `${STAGE}/server`,
  client: `${STAGE}/client`,
  frame: `${STAGE}/frame`,
  licenses: `${STAGE}/licenses`,
  nodeModules: `${STAGE}/node_modules`,
  packageJson: `${STAGE}/package.json`,
  bin: `${STAGE}/bin`,
  visorBundle: `${STAGE}/visor-cli`,
  runtime: `${STAGE}/runtime`,
  linuxIcon: `${STAGE}/visor-icon.png`,
} as const;
