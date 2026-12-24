import { EVERY_PULL_LIMIT, splitRepository, uniquePulls } from '@visor/shared/github/github';
import type {
  GithubLabelChange,
  GithubMergeInput,
  GithubPull,
  GithubPulls,
  GithubPullsQuery,
  GithubRerunInput,
  GithubReviewerChange,
  GithubReviewInput,
  GithubThreadReply,
} from '@visor/shared/github/github';
import { githubImageUrl } from '@visor/shared/images/github-images';
import { RequestError } from '@visor/shared/responses';
import type { GithubRepositories } from '@visor/shared/settings/settings';
import { LRUCache } from 'lru-cache';

import { abortable, createPromiseCache, memoPromise } from '~/server/cache/promises';

import { ghAt } from './commands';
import type { GhCommand } from './commands';
import { GITHUB_READ_FAILED } from './failures';
import { fetchGithubImage } from './images';
import {
  GithubError,
  graphql,
  ownerQualifiers,
  readAuthored,
  readLabels,
  readPanelJobLog,
  readPull,
  readPullDiff,
  readPullId,
  readReviewerCandidates,
  readReviewRequests,
  readRun,
  readRuns,
  readTicketPulls,
  readViewedFiles,
  searchPulls,
} from './panel-reads';
import { AccountsSchema, ViewerSchema } from './panel-schema';
import {
  changeLabel,
  changeReviewer,
  changeThread,
  comment,
  describe,
  markViewed,
  merge,
  ready,
  rerunJob,
  rerunRun,
  review,
  setState,
} from './panel-writes';
import { createGithubFetch } from './rest';
import type { GithubFetch } from './rest';

// The pulls and runs views poll together, so they share one read of the owner's pull requests.
const AUTHORED_FRESH = 15_000;

const DIFF_KEPT = 10 * 60_000;

const SEARCH_ATTEMPTS = 3;

const STATE_SEARCH: Record<GithubPullsQuery['state'], string> = {
  open: 'is:open',
  closed: 'is:closed is:unmerged',
  merged: 'is:merged',
};

const IMAGE_SOURCES_MS = 60_000;

const HIDDEN: Record<GithubRepositories, string> = {
  mine: 'This instance shows only repositories under your own GitHub account.',
  organizations: "This instance shows only your organizations' repositories.",
};

// Whether a repository's owner is the signed-in account, which GitHub compares without case.
const own = (login: string, repository: string) =>
  Boolean(login) && splitRepository(repository).owner.toLowerCase() === login.toLowerCase();

const shows = (scope: GithubRepositories | undefined, login: string, repository: string) => {
  if (scope === 'mine') return own(login, repository);

  if (scope === 'organizations') return Boolean(login) && !own(login, repository);

  return true;
};

export const createGithubPanel = (
  command: GhCommand = ghAt('gh'),
  github: GithubFetch = createGithubFetch(),
  scope: () => Promise<GithubRepositories | undefined> = async () => undefined,
) => {
  const login = memoPromise(() =>
    graphql(command, ViewerSchema, 'query { viewer { login } }', {}).then(
      (data) => data.viewer.login,
    ),
  );

  const accounts = memoPromise(() =>
    graphql(
      command,
      AccountsSchema,
      'query { viewer { login organizations(first: 100) { nodes { login } } } }',
      {},
    ).then(({ viewer }) => ({
      login: viewer.login,
      organizations: viewer.organizations.nodes.map((node) => node.login),
    })),
  );

  // No caller's signal reaches this read, since another view may be waiting on it too. A write
  // forgets it, so the lists show what the owner just did.
  const authoredReads = createPromiseCache<
    GithubPullsQuery['state'],
    Awaited<ReturnType<typeof readAuthored>>
  >({
    ttlMs: AUTHORED_FRESH,
    maxEntries: 3,
  });

  const ownPulls = (state: GithubPullsQuery['state']) =>
    authoredReads.read(state, () => readAuthored(command, state));

  const everyReads = createPromiseCache<string, GithubPull[]>({
    ttlMs: AUTHORED_FRESH,
    maxEntries: 9,
  });

  const pullReads = createPromiseCache<
    string,
    Pick<Awaited<ReturnType<typeof readPull>>, 'detail' | 'diffTooLarge'>
  >({
    ttlMs: AUTHORED_FRESH,
    maxEntries: 32,
    lastGood: true,
  });

  const detailOf = async (repository: string, number: number, fresh = false) => {
    const { detail } = await pullReads.read(
      `${repository}#${number}`,
      async () => {
        const { images: _images, ...read } = await readPull(command, repository, number);

        return read;
      },
      fresh,
    );

    return detail;
  };

  const diffReads = createPromiseCache<string, { patch: string; head?: string; base?: string }>({
    ttlMs: DIFF_KEPT,
    maxEntries: 4,
  });

  const diffOf = async (repository: string, number: number) => {
    const key = `${repository}#${number}`;
    const detail = detailOf(repository, number).catch(() => undefined);

    const load = async () => {
      const [{ patch }, read] = await Promise.all([
        readPullDiff(command, repository, number, pullReads.last(key)?.value.diffTooLarge),
        detail,
      ]);

      if (!read) diffReads.forget(key);

      return { patch, head: read?.merge.head, base: read?.pull.base };
    };

    const reading = diffReads.read(key, load);
    const [kept, current] = await Promise.all([reading, detail]);

    if (!current || (kept.head === current.merge.head && kept.base === current.pull.base)) {
      return { patch: kept.patch };
    }

    const { patch } = await diffReads.read(key, load, diffReads.read(key, load) === reading);

    return { patch };
  };

  // Search sometimes answers with nothing and doesn't say so. Empty is the usual answer, so it's
  // only asked again when the last answer had review requests.
  let hadRequests = false;
  let inFlightRequests: Promise<GithubPull[]> | undefined;

  const reviewRequests = (signal?: AbortSignal) => {
    if (signal?.aborted) return abortable(Promise.resolve([]), signal);

    const read = (inFlightRequests ??= (async () => {
      let answer = await readReviewRequests(command);

      for (
        let attempt = 1;
        hadRequests && !answer.requested && attempt < SEARCH_ATTEMPTS;
        attempt += 1
      ) {
        answer = await readReviewRequests(command);
      }

      hadRequests = answer.requested > 0;

      return answer.pulls;
    })().finally(() => {
      inFlightRequests = undefined;
    }));

    return abortable(read, signal);
  };

  const visibleAuthored = async (state: GithubPullsQuery['state'] = 'open') => {
    const [own, current] = await Promise.all([ownPulls(state), scope()]);

    return {
      login: own.login,
      authored: own.authored.filter((pull) => shows(current, own.login, pull.repository)),
      current,
    };
  };

  const visiblePulls = async (
    signal?: AbortSignal,
    state: GithubPullsQuery['state'] = 'open',
  ): Promise<GithubPulls> => {
    const [{ login, authored, current }, reviewing] = await Promise.all([
      visibleAuthored(state),
      state === 'open' ? reviewRequests(signal) : [],
    ]);

    return {
      login,
      authored,
      reviewing: reviewing.filter((pull) => shows(current, login, pull.repository)),
    };
  };

  const searchEveryPull = async (state: GithubPullsQuery['state']) => {
    const [account, current] = await Promise.all([accounts(), scope()]);

    return everyReads.read(`${current ?? 'all'}:${state}`, () =>
      searchPulls(
        command,
        STATE_SEARCH[state],
        ownerQualifiers(account, current),
        undefined,
        EVERY_PULL_LIMIT,
      ),
    );
  };

  const everyPull = async (
    signal?: AbortSignal,
    state: GithubPullsQuery['state'] = 'open',
  ): Promise<GithubPull[]> => {
    const [found, own] = await Promise.all([searchEveryPull(state), visiblePulls(signal, state)]);

    return uniquePulls([...found, ...own.authored, ...own.reviewing]);
  };

  const readOverview = async (signal?: AbortSignal) => {
    const [open, found, merged] = await Promise.all([
      visiblePulls(signal, 'open'),
      searchEveryPull('open'),
      visiblePulls(signal, 'merged'),
    ]);

    return {
      open,
      every: uniquePulls([...found, ...open.authored, ...open.reviewing]),
      merged,
    };
  };

  const shown = async <T>(repository: string, use: () => Promise<T>) => {
    const current = await scope();

    if (current && !shows(current, await login(), repository)) {
      throw new GithubError(HIDDEN[current]);
    }

    return use();
  };

  const imageSources = new LRUCache<string, Map<string, string>>({
    max: 32,
    ttl: IMAGE_SOURCES_MS,
  });

  const wrote = <T>(repository: string, use: () => Promise<T>) =>
    shown(repository, use).finally(() => {
      authoredReads.clear();
      everyReads.clear();
      pullReads.clear();
    });

  return {
    readOverview,
    readPulls: visiblePulls,
    readEveryPull: everyPull,
    readPull: (
      repository: string,
      number: number,
      signal?: AbortSignal,
      { fresh = false }: { fresh?: boolean } = {},
    ) =>
      shown(repository, () => {
        if (fresh) diffReads.forget(`${repository}#${number}`);

        return abortable(detailOf(repository, number, fresh), signal);
      }),
    readImage: (repository: string, number: number, source: string, signal: AbortSignal) =>
      shown(repository, async () => {
        const original = githubImageUrl(source);

        if (!original) return undefined;

        const resolve = async () => {
          const { images } = await readPull(command, repository, number, signal);

          imageSources.set(`${repository}#${number}`, images);

          return images.get(original);
        };

        // A pull with ten images asks ten times as it opens, which shouldn't run gh ten times.
        const target =
          imageSources.get(`${repository}#${number}`)?.get(original) ?? (await resolve());

        return target ? fetchGithubImage(target, signal, fetch, resolve) : undefined;
      }),
    readViewedFiles: (repository: string, number: number, signal?: AbortSignal) =>
      shown(repository, async () => ({
        paths: await readViewedFiles(command, repository, number, signal),
      })),
    setViewedFile: (repository: string, number: number, path: string, viewed: boolean) =>
      shown(repository, async () => {
        const id = await readPullId(command, repository, number);

        if (!id) throw new GithubError(GITHUB_READ_FAILED);

        await markViewed(command, id, path, viewed);
      }),
    readPullDiff: (repository: string, number: number, signal?: AbortSignal) =>
      shown(repository, () => abortable(diffOf(repository, number), signal)),
    readRuns: async (signal?: AbortSignal) => readRuns(command, await visibleAuthored(), signal),
    readTicketPulls: async (key: string, signal?: AbortSignal) => {
      const [account, current] = await Promise.all([accounts(), scope()]);
      const found = await readTicketPulls(command, key, account, signal);

      return found.filter((pull) => shows(current, account.login, pull.repository));
    },
    searchPulls: async (query: string, signal?: AbortSignal) => {
      const term = query.trim();

      if (!term || term.length > 200 || /\p{Cc}/u.test(term)) {
        throw new RequestError('invalid-request', 'Search for up to 200 characters.');
      }

      const [account, current] = await Promise.all([accounts(), scope()]);
      const found = await searchPulls(command, term, ownerQualifiers(account), signal);

      return found.filter((pull) => shows(current, account.login, pull.repository));
    },
    readRun: (repository: string, id: number, signal?: AbortSignal) =>
      shown(repository, () => readRun(command, repository, id, signal)),
    readJobLog: (repository: string, job: number, signal?: AbortSignal) =>
      shown(repository, () => readPanelJobLog(github, repository, job, signal)),
    comment: (repository: string, number: number, body: string) =>
      wrote(repository, () => comment(command, repository, number, body)),
    ready: (repository: string, number: number) =>
      wrote(repository, () => ready(command, repository, number)),
    draft: (repository: string, number: number) =>
      wrote(repository, () => ready(command, repository, number, true)),
    close: (repository: string, number: number) =>
      wrote(repository, () => setState(command, repository, number, 'closed')),
    reopen: (repository: string, number: number) =>
      wrote(repository, () => setState(command, repository, number, 'open')),
    describe: (repository: string, number: number, body: string) =>
      wrote(repository, () => describe(command, repository, number, body)),
    review: (repository: string, number: number, input: GithubReviewInput) =>
      wrote(repository, () => review(command, repository, number, input)),
    merge: (repository: string, number: number, input: GithubMergeInput) =>
      wrote(repository, () => merge(command, repository, number, input)),
    changeReviewer: (repository: string, number: number, change: GithubReviewerChange) =>
      wrote(repository, () => changeReviewer(command, repository, number, change)),
    readLabels: (repository: string, signal?: AbortSignal) =>
      shown(repository, () => readLabels(command, repository, signal)),
    changeLabel: (repository: string, number: number, change: GithubLabelChange) =>
      wrote(repository, () => changeLabel(command, repository, number, change)),
    resolveThread: (repository: string, number: number, thread: string) =>
      wrote(repository, () => changeThread(command, repository, number, thread, 'resolve')),
    unresolveThread: (repository: string, number: number, thread: string) =>
      wrote(repository, () => changeThread(command, repository, number, thread, 'unresolve')),
    replyToThread: (repository: string, number: number, { thread, body }: GithubThreadReply) =>
      wrote(repository, () =>
        changeThread(command, repository, number, thread, 'reply', ['-f', `body=${body}`]),
      ),
    rerunJob: (repository: string, job: number) =>
      wrote(repository, () => rerunJob(command, repository, job)),
    rerunRun: (repository: string, id: number, input: GithubRerunInput) =>
      wrote(repository, () => rerunRun(command, repository, id, input)),
    readReviewerCandidates: (
      repository: string,
      number: number,
      query: string,
      signal?: AbortSignal,
    ) =>
      shown(repository, () => readReviewerCandidates(command, repository, number, query, signal)),
  };
};

export type GithubPanel = ReturnType<typeof createGithubPanel>;
