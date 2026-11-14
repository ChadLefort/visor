import {
  type Instance,
  InstanceSchema,
  MAX_INSTANCES,
  RECOVERY_KEY,
} from '@visor/shared/instances';
import { isSafeNext } from '@visor/shared/link';
import { hasFields, latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

/**
 * Where the installed app was, so reopening it lands there again: the page it showed and, when it
 * showed another instance, that instance and its page. iOS starts an installed app over at its home
 * page whenever it's been closed.
 */
type Resume = { page?: string; instance?: { url: string; page: string } };

/** What the app needs when it can't reach this instance: where it was, and the others to try. */
type Recovery = { resume: Resume; instances: Instance[] };

const isPage = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length < 4096 &&
  value.startsWith('/') &&
  !value.startsWith('//') &&
  !/[\\\p{Cc}]/u.test(value);

/** A retry must not replay an expired, one-time sign-in claim. */
export const resumePage = (page: string): string => {
  if (!isPage(page)) return '/';

  const url = new URL(page, 'https://pi.invalid');

  if (url.pathname === '/api/auth/linked') {
    const next = url.searchParams.get('next');

    return next && isSafeNext(next) ? resumePage(next) : '/';
  }

  if (/^\/(api|auth)(\/|$)/.test(url.pathname)) return '/';

  return page;
};

type Framed = NonNullable<Resume['instance']>;

const isFramed = (value: unknown): value is Framed =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Framed).url === 'string' &&
  isPage((value as Framed).page);

const isResume = (value: unknown): value is Resume => {
  if (typeof value !== 'object' || value === null) return false;

  const { page, instance } = value as Resume;

  return (page === undefined || isPage(page)) && (instance === undefined || isFramed(instance));
};

const isInstance = (value: unknown) => z.validate(InstanceSchema, value);

const isInstances = (value: unknown): value is Instance[] =>
  Array.isArray(value) && value.every(isInstance);

const kept = (instances: readonly Instance[]) =>
  instances
    .map(({ name, url }) => ({ name, url }))
    .filter(isInstance)
    .slice(0, MAX_INSTANCES + 1);

export const recovery = persistedStore<Recovery>({
  key: RECOVERY_KEY,
  defaults: { resume: {}, instances: [] },
  accept: (value): value is Recovery =>
    hasFields<Recovery>(value, { resume: isResume, instances: isInstances }),
});

export const readResume = (): Resume => recovery.getState().resume;

// Read again first, so a change here can't drop one another window just made.
const changeResume = (change: (resume: Resume) => Resume) =>
  recovery.setState({ resume: change(latest(recovery).resume) });

export const rememberPage = (page: string) => {
  if (isPage(page)) changeResume((resume) => ({ ...resume, page: resumePage(page) }));
};

/** The instance shown in front of this app and its page, or none once the app shows its own. */
export const rememberInstance = (url: string | null, page = '/') =>
  changeResume(({ instance: _, ...rest }) =>
    url && isPage(page) ? { ...rest, instance: { url, page: resumePage(page) } } : rest,
  );

/** Recovery needs addresses, not credentials, settings or conversation contents. */
export const rememberOfflineInstances = (instances: readonly Instance[]) => {
  const saved = kept(instances);

  if (JSON.stringify(saved) !== JSON.stringify(recovery.getState().instances))
    recovery.setState({ instances: saved });
};

let launch: boolean | undefined;

/**
 * Whether the app opened at its home page, which `/` sends to Chats, with nothing to open, like a
 * notice's `?instance=`. Read before the app moves anywhere, then kept for the page's life.
 */
export const openedAtHome = () => {
  launch ??= ['/', '/chat'].includes(window.location.pathname) && !window.location.search;

  return launch;
};
