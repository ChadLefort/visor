import { DiffScopeSchema, isDiffScope, scopeCommit } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type {
  GitAction,
  GitActionRequest,
  GitActionResult,
  GitCommitMessage,
  GitGraphRow,
  GitPreview,
  GitStatus,
} from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';
import { SettingsUpdateSchema } from '@visor/shared/settings/settings';
import type { SettingsSnapshot } from '@visor/shared/settings/settings';

import { emptyLanes, layOut } from '~/server/git/layout';
import type { LaneState } from '~/server/git/layout';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import {
  graphPage,
  HUGE_COMMITS,
  HUGE_REFS,
  hugeCommit,
  hugeIndex,
  hugeRef,
} from './git-graph.fixture';

const SHARED = {
  status: GIT_ROUTES.status.answer.parse(fixtures.status),
  stopped: GIT_ROUTES.status.answer.parse(fixtures.stoppedStatus),
  file: GIT_ROUTES.file.answer.parse(fixtures.file),
  graph: GIT_ROUTES.graph.answer.parse(fixtures.graph),
  searched: GIT_ROUTES.graph.answer.parse(fixtures.graphs.search),
  focused: GIT_ROUTES.graph.answer.parse(fixtures.graphs.focus),
  byAuthor: GIT_ROUTES.graph.answer.parse(fixtures.graphs.author),
  authors: GIT_ROUTES.authors.answer.parse(fixtures.authors),
  commit: GIT_ROUTES.commit.answer.parse(fixtures.commit),
  refs: GIT_ROUTES.refs.answer.parse(fixtures.refs),
  previews: {
    rebase: GIT_ROUTES.preview.answer.parse(fixtures.previews.rebase),
    'branch-delete': GIT_ROUTES.preview.answer.parse(fixtures.previews.deleteBranch),
    pull: GIT_ROUTES.preview.answer.parse(fixtures.previews.pull),
  } as Partial<Record<GitAction['kind'], GitPreview>>,
};

const AVATARS = '/api/git/avatar/';

const avatarImage = (key: string) =>
  key === 'u5002'
    ? new Response(null, { status: 404 })
    : new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#569cd6"/></svg>',
        { headers: { 'Content-Type': 'image/svg+xml' } },
      );

export const fixtureStatus = (overrides: Partial<GitStatus> = {}, stopped = false): GitStatus => ({
  ...(stopped ? SHARED.stopped : SHARED.status),
  ...overrides,
});

const smallGraph = (url: URL) => {
  const query = url.searchParams.get('query');

  if (query) {
    return SHARED.searched.search?.matches.some(({ id }) => id.startsWith(query))
      ? SHARED.searched
      : { ...SHARED.graph, search: { total: 0, matches: [] } };
  }

  if (url.searchParams.has('author')) return SHARED.byAuthor;

  if (url.searchParams.has('focus')) return SHARED.focused;

  return SHARED.graph;
};

const PAGE = 200;

const hugeGraph = () => {
  let built: { cap: number; lanes: LaneState; pages: GitGraphRow[][] } | undefined;

  return (url: URL) => {
    const cap = GIT_ROUTES.graph.query.shape.lanes.parse(
      url.searchParams.get('lanes') ?? undefined,
    );

    const at = Number(url.searchParams.get('cursor') ?? 0);

    if (built?.cap !== cap) built = { cap, lanes: emptyLanes(), pages: [] };

    const { lanes, pages } = built;

    while (pages.length <= at) {
      const start = pages.length * PAGE;

      pages.push(
        Array.from({ length: Math.min(PAGE, HUGE_COMMITS - start) }, (_, index) => {
          const commit = hugeCommit(start + index);
          const { focused: _focused, ...laidOut } = layOut(lanes, commit, cap);

          return { ...commit, ...laidOut, own: false, dim: false };
        }),
      );
    }

    const page = graphPage(
      pages[at] ?? [],
      cap,
      (at + 1) * PAGE < HUGE_COMMITS ? String(at + 1) : null,
    );

    const query = url.searchParams.get('query');

    return query && at === 0 ? { ...page, search: hugeSearch(query) } : page;
  };
};

const hugeSearch = (query: string) => {
  const matches = Array.from({ length: HUGE_COMMITS }, (_, row) => row)
    .filter((row) => hugeCommit(row).id.startsWith(query))
    .map((row) => ({ id: hugeCommit(row).id, row }));

  return { total: matches.length, matches };
};

const refsPage = (url: URL, huge: boolean) => {
  const kind = url.searchParams.get('kind') ?? 'branch';
  const query = (url.searchParams.get('query') ?? '').toLowerCase();
  const start = Number(url.searchParams.get('cursor') ?? 0);

  const all = huge
    ? Array.from({ length: HUGE_REFS }, (_, index) => hugeRef(index))
    : SHARED.refs.refs;

  const matching = all.filter((ref) => ref.kind === kind && ref.name.toLowerCase().includes(query));

  return {
    refs: matching.slice(start, start + 50),
    cursor: start + 50 < matching.length ? String(start + 50) : null,
  };
};

const commitDetail = (id: string, huge: boolean) => {
  if (!huge) return { ...SHARED.commit, id, short: id.slice(0, 7) };

  return { ...SHARED.commit, ...hugeCommit(hugeIndex(id)) };
};

const fileAt = (url: URL) => {
  const path = url.searchParams.get('path') ?? SHARED.file.path;

  return { ...SHARED.file, path, patch: SHARED.file.patch.replaceAll(SHARED.file.path, path) };
};

const preview = (action: GitAction): GitPreview =>
  SHARED.previews[action.kind] ?? {
    summary: `${action.kind[0]?.toUpperCase()}${action.kind.slice(1).replace('-', ' ')}`,
    lost: action.kind === 'discard' ? ['Unstaged edits to the selected files'] : [],
    details: action.kind === 'push' ? ['0f98b1f TEST-431: Greet test subjects by name'] : [],
    undoable: action.kind !== 'discard',
    confirm: 'confirm-token',
    alternatives: [],
  };

const compared = (url: URL) => {
  const scope = DiffScopeSchema.parse(url.searchParams.get('scope') ?? 'working');
  const id = isDiffScope(scope) ? scopeCommit(scope) : undefined;
  const { answer, missing } = fixtures.compare;

  if (id && answer.base.startsWith(id)) return { ...answer, scope };

  return { ...missing.answer, scope, reason: `${id ?? scope} isn't a commit in this checkout.` };
};

const MODELS_CATALOG = {
  models: [
    {
      provider: 'anthropic',
      id: 'claude-opus-5-5',
      name: 'Claude Opus 5.5',
      contextWindow: 1_000_000,
      thinkingLevels: ['off', 'low', 'medium', 'high'],
    },
    {
      provider: 'anthropic',
      id: 'claude-haiku-5-5',
      name: 'Claude Haiku 5.5',
      contextWindow: 200_000,
      thinkingLevels: ['off', 'low', 'medium', 'high'],
    },
  ],
  runnable: ['anthropic/claude-opus-5-5', 'anthropic/claude-haiku-5-5'],
  availability: 'available',
  workspace: { path: null, branch: null },
};

type GitBackendOptions = {
  huge?: boolean;
  expireCursor?: boolean;
  stopped?: boolean;
  status?: Partial<GitStatus>;
  commitMessage?: GitCommitMessage;
  commitResult?: GitActionResult;
};

const moved = (status: GitStatus, from: 'staged' | 'unstaged', paths: string[]) => {
  const to = from === 'staged' ? 'unstaged' : 'staged';
  const moving = status[from].filter(({ path }) => paths.includes(path));

  return {
    ...status,
    [to]: [...status[to].filter(({ path }) => !paths.includes(path)), ...moving],
    [from]: status[from].filter(({ path }) => !paths.includes(path)),
  };
};

export const gitBackend = ({
  huge = false,
  expireCursor = false,
  stopped = false,
  status: overrides,
  commitMessage = { message: 'Add greeting banner to home page', truncated: false },
  commitResult,
}: GitBackendOptions = {}) => {
  let expired = !expireCursor;
  let status = fixtureStatus(overrides, stopped);
  let settings: SettingsSnapshot = structuredClone(settingsFixture);
  const requests: { path: string; body: unknown }[] = [];
  const graphPages: string[] = [];
  const graph = huge ? hugeGraph() : smallGraph;

  const act = ({ action }: GitActionRequest) => {
    const paths =
      'selection' in action && 'paths' in action.selection ? action.selection.paths : [];

    if (action.kind === 'stage') status = moved(status, 'unstaged', paths);

    if (action.kind === 'unstage') status = moved(status, 'staged', paths);

    if (action.kind === 'discard') {
      status = { ...status, unstaged: status.unstaged.filter(({ path }) => !paths.includes(path)) };
    }

    if (action.kind === 'commit') {
      if (commitResult && commitResult.outcome !== 'done') return commitResult;

      status = { ...status, staged: [] };

      if (commitResult) return commitResult;
    }

    const history = !['stage', 'unstage', 'discard', 'commit', 'push'].includes(action.kind);

    return {
      outcome: 'done',
      message: preview(action).summary,
      ...(history ? { undo: 'undo-1' } : {}),
    };
  };

  const posts: Record<string, (body: unknown) => unknown> = {
    [GIT_ROUTES.preview.path]: (body) => preview(GIT_ROUTES.preview.body.parse(body)),
    [GIT_ROUTES.action.path]: (body) => act(GIT_ROUTES.action.body.parse(body)),
    [GIT_ROUTES.undo.path]: () => fixtures.results.done,
    [GIT_ROUTES.ask.path]: () => fixtures.ask,
    [GIT_ROUTES.commitMessage.path]: (body) => {
      GIT_ROUTES.commitMessage.body.parse(body);

      return commitMessage;
    },
    [GIT_ROUTES.resolve.path]: (body) => {
      const known: Record<string, unknown> = fixtures.resolve.answer.commits;

      return {
        commits: Object.fromEntries(
          GIT_ROUTES.resolve.body
            .parse(body)
            .hashes.map((hash) => [hash, known[hash] ?? { state: 'missing' }]),
        ),
      };
    },
  };

  const gets: Record<string, (url: URL) => unknown> = {
    [GIT_ROUTES.status.path]: () => status,
    [GIT_ROUTES.file.path]: fileAt,
    [GIT_ROUTES.graph.path]: (url) => {
      graphPages.push(url.search);

      if (!expired && url.searchParams.has('cursor')) {
        expired = true;

        return Response.json({ error: 'The graph moved.' }, { status: 409 });
      }

      return graph(url);
    },
    [GIT_ROUTES.refs.path]: (url) => refsPage(url, huge),
    [GIT_ROUTES.authors.path]: () => SHARED.authors,
    [GIT_ROUTES.commit.path]: (url) => commitDetail(url.searchParams.get('id') ?? '', huge),
    [GIT_ROUTES.commitFile.path]: fileAt,
    [GIT_ROUTES.undoList.path]: () => ({ entries: [] }),
    '/api/tickets/TEST-431/diff': compared,
    '/api/models/available': () => MODELS_CATALOG,
    '/api/settings': () => settings,
  };

  const handle = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname.startsWith(AVATARS)) return avatarImage(url.pathname.slice(AVATARS.length));

    if (request.method === 'PUT' && url.pathname === '/api/settings') {
      const body: unknown = await request.json();
      const parsed = SettingsUpdateSchema.parse(body);

      requests.push({ path: url.pathname, body: parsed });
      settings = {
        ...settings,
        revision: parsed.revision + 1,
        activeRevision: parsed.revision + 1,
        restartRequired: false,
        settings: parsed.settings,
      };

      return Response.json(settings);
    }

    if (request.method === 'POST') {
      const answer = posts[url.pathname];

      if (!answer) return;

      const body: unknown = await request.json();

      requests.push({ path: url.pathname, body });

      return Response.json(answer(body));
    }

    const answer = gets[url.pathname]?.(url);

    if (answer instanceof Response) return answer;

    return answer === undefined ? undefined : Response.json(answer);
  };

  return { handle, requests, graphPages };
};
