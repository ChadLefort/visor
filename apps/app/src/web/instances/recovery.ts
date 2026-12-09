import { InstanceSchema, MAX_INSTANCES, RECOVERY_KEY } from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import { isSafeNext, LINKED_SIGN_IN_PATH } from '@visor/shared/link/link';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

const isPage = (value: string) =>
  value.length < 4096 &&
  value.startsWith('/') &&
  !value.startsWith('//') &&
  !/[\\\p{Cc}]/u.test(value);

/** A retry must not replay an expired, one-time sign-in claim. */
export const resumePage = (page: string): string => {
  if (!isPage(page)) return '/';

  const url = new URL(page, 'https://pi.invalid');

  if (url.pathname === LINKED_SIGN_IN_PATH) {
    const next = url.searchParams.get('next');

    return next && isSafeNext(next) ? resumePage(next) : '/';
  }

  if (/^\/(api|auth)(\/|$)/.test(url.pathname)) return '/';

  return page;
};

const PageSchema = z.string().check(z.refine(isPage));

const ResumeSchema = z.object({
  page: z.optional(PageSchema),
  instance: z.optional(z.object({ url: z.string(), page: PageSchema })),
});

/** iOS starts an installed app over at its home page whenever it's been closed. */
type Resume = z.infer<typeof ResumeSchema>;

const RecoverySchema = z.object({ resume: ResumeSchema, instances: z.array(InstanceSchema) });

const isInstance = (value: unknown) => z.validate(InstanceSchema, value);

const kept = (instances: readonly Instance[]) =>
  instances
    .map(({ name, url }) => ({ name, url }))
    .filter(isInstance)
    .slice(0, MAX_INSTANCES + 1);

export const recovery = persistedStore<z.infer<typeof RecoverySchema>>({
  key: RECOVERY_KEY,
  defaults: { resume: {}, instances: [] },
  schema: z.partial(RecoverySchema),
});

export const readResume = (): Resume => recovery.getState().resume;

// Read again first, so a change here can't drop one another window just made.
const changeResume = (change: (resume: Resume) => Resume) =>
  recovery.setState({ resume: change(latest(recovery).resume) });

export const rememberPage = (page: string) => {
  if (isPage(page)) changeResume((resume) => ({ ...resume, page: resumePage(page) }));
};

export const rememberInstance = (url: string | null, page = '/') =>
  changeResume(({ instance: _, ...rest }) =>
    url && isPage(page) ? { ...rest, instance: { url, page: resumePage(page) } } : rest,
  );

/** Recovery needs addresses, not credentials, settings or conversation contents. */
export const rememberOfflineInstances = (instances: readonly Instance[]) => {
  const saved = kept(instances);

  if (JSON.stringify(saved) !== JSON.stringify(recovery.getState().instances)) {
    recovery.setState({ instances: saved });
  }
};

let launch: boolean | undefined;

export const openedAtHome = () => {
  launch ??= ['/', '/chat'].includes(window.location.pathname) && !window.location.search;

  return launch;
};
