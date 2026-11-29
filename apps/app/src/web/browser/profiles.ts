import { isGeneralChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';
import { hasFields, isStringList, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { desktopBridge } from '~/web/shared/desktop-bridge';

const ownProfile = (key: string) => `persist:visor-${key.toLowerCase()}`;

// No key starts with an underscore, so no ticket's own profile has these names.
const GENERAL_PROFILE = 'persist:visor-_general';

const PROJECT_PROFILE = 'persist:visor-_project-';

// FNV-1a, twice over, as a profile name may only use a few characters and a path uses any.
const fnv = (text: string, seed: number) => {
  let hash = seed;

  for (const character of text) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
};

export const projectProfile = (path: string) =>
  `${PROJECT_PROFILE}${fnv(path, 0x81_1c_9d_c5)}${fnv(path, 0x05_0c_5d_1f)}`;

export const browserProfile = (item: Ticket, projects: ReadonlySet<string>) => {
  if (isGeneralChat(item)) return GENERAL_PROFILE;

  return item.repository && projects.has(item.repository)
    ? projectProfile(item.repository)
    : ownProfile(item.key);
};

type Kept = { keys: string[]; projects?: string[] };

const profiles = persistedStore({
  key: 'visor:browser:profiles',
  defaults: { keys: [], projects: [] } as Kept,
  accept: (value): value is Kept =>
    hasFields(value, { keys: isStringList }) &&
    (!('projects' in value) || isStringList(value.projects)),
});

// When this window last made a view in each conversation's own profile, so an answer asked before
// that can't clear it.
const madeAt = new Map<string, number>();

export const keepBrowserProfile = (key: string, profile: string) => {
  const { keys, projects = [] } = latest(profiles);

  if (profile === ownProfile(key)) madeAt.set(key, Date.now());

  if (profile === ownProfile(key) && !keys.includes(key)) {
    profiles.setState({ keys: [...keys, key] });
  } else if (profile.startsWith(PROJECT_PROFILE) && !projects.includes(profile)) {
    profiles.setState({ projects: [...projects, profile] });
  }
};

export const useOwnProfileKeys = () => useStore(profiles, (state) => state.keys);

export type GoneConversations = {
  asked: number;
  of: number;
  keys: ReadonlySet<string>;
};

/**
 * Whether one answer says too many are gone to believe: more than five, or more than half of
 * three or more. A backend serving another profile knows none of this device's conversations or
 * projects, and would otherwise clear every sign-in at once. What's held
 * back is kept and asked about again; a real removal of one or two still clears.
 */
const tooMany = (gone: number, of: number) => gone > 5 || (of > 2 && gone > of / 2);

const holdBack = (what: string, gone: number, of: number) => {
  if (!tooMany(gone, of)) return false;

  console.warn(
    `Visor kept the browser sign-ins of ${gone} of ${of} ${what} the backend says are gone, as too many to be sure of.`,
  );

  return true;
};

const goneNow = (key: string, gone: GoneConversations, inUse: ReadonlySet<string>) =>
  gone.keys.has(key) && !inUse.has(key) && (madeAt.get(key) ?? -Infinity) < gone.asked;

export const dropBrowserProfiles = (
  gone: GoneConversations | undefined,
  inUse: ReadonlySet<string>,
  presentProjects: ReadonlySet<string>,
) => {
  const { keys, projects = [] } = latest(profiles);
  const named = new Set([...presentProjects].map(projectProfile));
  const ownGone = gone ? keys.filter((key) => goneNow(key, gone, inUse)) : [];
  const projectsGone = projects.filter((profile) => !named.has(profile));
  const cleared = gone && holdBack('conversations', gone.keys.size, gone.of) ? [] : ownGone;

  const goneProjects = holdBack('projects', projectsGone.length, projects.length)
    ? []
    : projectsGone;

  if (!cleared.length && !goneProjects.length) return;

  for (const key of cleared) {
    desktopBridge()?.clearBrowser(ownProfile(key));
    madeAt.delete(key);
  }

  for (const profile of goneProjects) desktopBridge()?.clearBrowser(profile);

  profiles.setState({
    keys: keys.filter((key) => !cleared.includes(key)),
    projects: projects.filter((profile) => !goneProjects.includes(profile)),
  });
};
