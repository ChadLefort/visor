import type { LinuxPackage } from '@visor/shared/build/desktop-runtime';
import type { OwnUpdate } from '@visor/shared/link/link';

export type Install = () => Promise<void>;

export type UpdateRun = {
  report: (step: NonNullable<OwnUpdate['step']>, percent?: number) => void;
  swap: (install: Install) => void;
};

export type UpdateItself = (version: string, run: UpdateRun) => Promise<void>;

export type InstalledAs = {
  command?: (version: string) => string;
  package?: LinuxPackage;
  updateItself?: UpdateItself;
  removeReplaced?: () => Promise<void>;
  takeFailure?: () => string | undefined;
};
