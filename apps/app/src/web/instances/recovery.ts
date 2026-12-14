import {
  instanceOrigin,
  InstanceSchema,
  MAX_INSTANCES,
  RECOVERY_KEY,
} from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import { isSafeNext, LINKED_SIGN_IN_PATH } from '@visor/shared/link/link';
import { isAppPage } from '@visor/shared/navigation/app-page';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

/** A retry must not replay an expired, one-time sign-in claim. */
export const resumePage = (page: string): string => {
  if (!isAppPage(page)) return '/';

  const url = new URL(page, 'https://pi.invalid');

  if (url.pathname === LINKED_SIGN_IN_PATH) {
    const next = url.searchParams.get('next');

    return next && isSafeNext(next) ? resumePage(next) : '/';
  }

  if (/^\/(api|auth)(\/|$)/.test(url.pathname)) return '/';

  return page;
};

const PageSchema = z.string().check(z.refine(isAppPage));

const ResumeSchema = z.object({
  page: z.optional(PageSchema),
  instance: z.optional(z.object({ url: z.string(), page: PageSchema })),
});

/** iOS starts an installed app over at its home page whenever it's been closed. */
type Resume = z.infer<typeof ResumeSchema>;

const RecoverySchema = z.object({
  resume: ResumeSchema,
  instances: z.array(InstanceSchema),
  pages: z.optional(z.record(z.string(), PageSchema)),
});

const isInstance = (value: unknown) => z.validate(InstanceSchema, value);

const kept = (instances: readonly Instance[]) =>
  instances
    .map(({ name, url }) => ({ name, url }))
    .filter(isInstance)
    .slice(0, MAX_INSTANCES + 1);

const recovery = persistedStore<z.infer<typeof RecoverySchema>>({
  key: RECOVERY_KEY,
  defaults: { resume: {}, instances: [] },
  schema: z.partial(RecoverySchema),
});

export const readResume = (): Resume => recovery.getState().resume;

export const rememberedInstancePage = (url: string): string | undefined => {
  const origin = instanceOrigin(url);

  return origin ? latest(recovery).pages?.[origin] : undefined;
};

const updatedPages = (
  current: Record<string, string> | undefined,
  url: string,
  page: string,
): Record<string, string> | undefined => {
  const origin = instanceOrigin(url);

  if (!origin) return current;

  const entries = Object.entries(current ?? {}).filter(([key]) => key !== origin);

  entries.push([origin, page]);

  return Object.fromEntries(entries.slice(-(MAX_INSTANCES + 1)));
};

// Read again first, so a change here can't drop one another window just made.
const changeResume = (change: (resume: Resume) => Resume) =>
  recovery.setState({ resume: change(latest(recovery).resume) });

export const rememberPage = (page: string) => {
  if (isAppPage(page)) changeResume((resume) => ({ ...resume, page: resumePage(page) }));
};

export const rememberInstancePage = (url: string, page: string) => {
  if (!isAppPage(page)) return;

  const clean = resumePage(page);
  const pages = updatedPages(latest(recovery).pages, url, clean);

  if (pages) recovery.setState({ pages });
};

export const rememberInstance = (url: string | null, page = '/') => {
  const current = latest(recovery);
  const { instance: _, ...rest } = current.resume;

  if (!url || !isAppPage(page)) {
    recovery.setState({ resume: rest });

    return;
  }

  const clean = resumePage(page);
  const pages = updatedPages(current.pages, url, clean);

  recovery.setState({
    resume: { ...rest, instance: { url, page: clean } },
    ...(pages ? { pages } : {}),
  });
};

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
