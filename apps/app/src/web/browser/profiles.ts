import { LINKED_PARTITION } from '@visor/shared/browser-pane-relay';
import { isGeneralChat, type Ticket } from '@visor/shared/types';
import { hasFields, isStringList, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { desktopBridge } from '@/web/shared/desktop-bridge';

const ownProfile = (key: string) => `persist:visor-${key.toLowerCase()}`;

// No key starts with an underscore, so no ticket's own profile has these names.
const GENERAL_PROFILE = 'persist:visor-_general';

const PROJECT_PROFILE = 'persist:visor-_project-';

// FNV-1a, twice over, as a profile name may only use a few characters and a path uses any.
const fnv = (text: string, seed: number) => {
  let hash = seed;

  for (const character of text) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
};

/** The profile every ticket and chat in a project shares, named for the project's folder. */
export const projectProfile = (path: string) =>
  `${PROJECT_PROFILE}${fnv(path, 0x811c9dc5)}${fnv(path, 0x050c5d1f)}`;

/**
 * A conversation's browser profile: its cookies and storage, kept on this device so its sign-ins
 * outlast a closed pane and a restart. Tickets and chats in one project share the project's, so
 * one sign-in covers them all. General chats share one, as they share Chrome's own profile outside
 * the pane. Anything else, like a chat in a folder that isn't a project, has its own.
 */
export const browserProfile = (item: Ticket, projects: ReadonlySet<string>) => {
  if (isGeneralChat(item)) return GENERAL_PROFILE;

  return item.repository && projects.has(item.repository)
    ? projectProfile(item.repository)
    : ownProfile(item.key);
};

type Kept = { keys: string[]; projects?: string[] };

// The tickets and projects with a profile on this device, so one removed while the app was closed
// is still found. `projects` holds the projects' profile names.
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

/**
 * Notes that a ticket's views are writing a profile of its own, or its project's. A linked pane's
 * profile isn't kept: only that pane's own sign-out clears it.
 */
export const keepBrowserProfile = (key: string, profile: string) => {
  if (LINKED_PARTITION.test(profile)) return;

  const { keys, projects = [] } = latest(profiles);

  if (profile === ownProfile(key)) madeAt.set(key, Date.now());

  if (profile === ownProfile(key) && !keys.includes(key))
    profiles.setState({ keys: [...keys, key] });
  else if (profile.startsWith(PROJECT_PROFILE) && !projects.includes(profile))
    profiles.setState({ projects: [...projects, profile] });
};

/** The conversations with a browser profile of their own on this device. */
export const useOwnProfileKeys = () => useStore(profiles, (state) => state.keys);

/**
 * Conversations the backend's board no longer has, from answers asked at `asked`. Only these lose
 * their sign-ins: a conversation the dashboard doesn't list may be archived or brought back since.
 */
export type GoneConversations = {
  asked: number;
  /** How many keys were asked about. */
  of: number;
  keys: ReadonlySet<string>;
};

/**
 * Whether one answer says too many are gone to believe: more than five, or more than half of
 * three or more. A backend serving another profile, or an older database, knows none of this
 * device's conversations or projects, and would otherwise clear every sign-in at once. What's held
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

// Gone by the board's answer, with no browser open here now and no view made since it was asked.
const goneNow = (key: string, gone: GoneConversations, inUse: ReadonlySet<string>) =>
  gone.keys.has(key) && !inUse.has(key) && (madeAt.get(key) ?? -Infinity) < gone.asked;

/**
 * Clears the profiles of tickets the board no longer has and of projects that are gone, leaving no
 * sign-ins behind once one is removed. Without an answer from the board, no ticket's is cleared.
 * The general chats' profile stays, whichever chats come and go.
 */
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
