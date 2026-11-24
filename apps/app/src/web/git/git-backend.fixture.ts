import { isDiffScope, scopeCommit } from '@visor/shared/diff-scopes';
import {
  GIT_DEFAULT_LANES,
  GIT_ROUTES,
  type GitAction,
  type GitActionRequest,
  GitAuthorsPageSchema,
  GitCommitSchema,
  GitFileDiffSchema,
  GitGraphPageSchema,
  type GitGraphRow,
  type GitPreview,
  GitPreviewSchema,
  GitRefsPageSchema,
  type GitStatus,
  GitStatusSchema,
} from '@visor/shared/git';
import fixtures from '@visor/shared/git.fixtures.json';
import { DiffScopeSchema, WorkspaceDiffSchema } from '@visor/shared/types';

import {
  graphLayout,
  graphPage,
  HUGE_COMMITS,
  HUGE_REFS,
  hugeCommit,
  hugeIndex,
  hugeRef,
} from './git-graph.fixture';

// The server's own answers for the demo's Aperture checkout, shared with its tests and the iPhone's.
const SHARED = {
  status: GitStatusSchema.parse(fixtures.status),
  stopped: GitStatusSchema.parse(fixtures.stoppedStatus),
  file: GitFileDiffSchema.parse(fixtures.file),
  graph: GitGraphPageSchema.parse(fixtures.graph),
  searched: GitGraphPageSchema.parse(fixtures.graphs.search),
  focused: GitGraphPageSchema.parse(fixtures.graphs.focus),
  byAuthor: GitGraphPageSchema.parse(fixtures.graphs.author),
  authors: GitAuthorsPageSchema.parse(fixtures.authors),
  commit: GitCommitSchema.parse(fixtures.commit),
  refs: GitRefsPageSchema.parse(fixtures.refs),
  previews: {
    rebase: GitPreviewSchema.parse(fixtures.previews.rebase),
    'branch-delete': GitPreviewSchema.parse(fixtures.previews.deleteBranch),
    pull: GitPreviewSchema.parse(fixtures.previews.pull),
  } as Partial<Record<GitAction['kind'], GitPreview>>,
};

const AVATARS = '/api/git/avatar/';

// Doug's picture is gone from GitHub, so his rows keep their monogram; everyone else's loads.
const avatarImage = (key: string) =>
  key === 'u5002'
    ? new Response(null, { status: 404 })
    : new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#569cd6"/></svg>',
        { headers: { 'Content-Type': 'image/svg+xml' } },
      );

/** The shared status, or the one stopped on conflicts, with these changes. */
export const fixtureStatus = (overrides: Partial<GitStatus> = {}, stopped = false): GitStatus => ({
  ...(stopped ? SHARED.stopped : SHARED.status),
  ...overrides,
});

/**
 * The server's answer for the filters asked: its search for the demo's third commit by SHA, its
 * focus on TEST-433, or Chell's commits alone. Other searches find nothing.
 */
const smallGraph = (url: URL) => {
  const query = url.searchParams.get('query');

  if (query)
    return SHARED.searched.search?.matches.some(({ id }) => id.startsWith(query))
      ? SHARED.searched
      : { ...SHARED.graph, search: { total: 0, matches: [] } };

  if (url.searchParams.has('author')) return SHARED.byAuthor;

  if (url.searchParams.has('focus')) return SHARED.focused;

  return SHARED.graph;
};

const PAGE = 200;

/** The huge repository's graph, laid out a page at a time as pages are asked for, in order. */
const hugeGraph = () => {
  const pages: GitGraphRow[][] = [];
  let layout = graphLayout();
  let cap = GIT_DEFAULT_LANES;

  return (url: URL) => {
    const lanes = Number(url.searchParams.get('lanes') ?? GIT_DEFAULT_LANES);
    const at = Number(url.searchParams.get('cursor') ?? 0);

    if (lanes !== cap) {
      cap = lanes;
      layout = graphLayout(cap);
      pages.length = 0;
    }

    while (pages.length <= at) {
      const start = pages.length * PAGE;

      pages.push(
        Array.from({ length: Math.min(PAGE, HUGE_COMMITS - start) }, (_, index) =>
          layout(hugeCommit(start + index)),
        ),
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

// The server's search of the whole huge history by an id prefix, each match with its row.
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

/** The shared file's diff, as the file asked for. */
const fileAt = (url: URL) => {
  const path = url.searchParams.get('path') ?? SHARED.file.path;

  return { ...SHARED.file, path, patch: SHARED.file.patch.replaceAll(SHARED.file.path, path) };
};

const preview = (action: GitAction): GitPreview =>
  SHARED.previews[action.kind] ?? {
    summary: `${action.kind[0]?.toUpperCase()}${action.kind.slice(1).replace('-', ' ')}`,
    lost: action.kind === 'discard' ? ['Unstaged edits to the selected files'] : [],
    details: action.kind === 'push' ? ['81458c8 TEST-431: Greet test subjects by name'] : [],
    undoable: action.kind !== 'discard',
    confirm: 'confirm-token',
    alternatives: [],
  };

/**
 * The chat's diff against a commit, as the server read it from 81458c8 to the working tree: for
 * that commit by any length of its id, and refused for one the checkout lacks.
 */
const compared = (url: URL) => {
  const scope = DiffScopeSchema.parse(url.searchParams.get('scope') ?? 'working');
  const id = isDiffScope(scope) ? scopeCommit(scope) : undefined;
  const { answer, missing } = fixtures.compare;

  if (id && answer.base.startsWith(id)) return WorkspaceDiffSchema.parse({ ...answer, scope });

  return WorkspaceDiffSchema.parse({
    ...missing.answer,
    scope,
    reason: `${id ?? scope} isn't a commit in this checkout.`,
  });
};

type GitBackendOptions = {
  /** A repository of 100,000 commits and 2,000 refs in place of the demo's. */
  huge?: boolean;
  /** The first page asked for by cursor answers 409, as when the refs moved. */
  expireCursor?: boolean;
  /** Stopped on conflicts, as the shared stopped status is. */
  stopped?: boolean;
  status?: Partial<GitStatus>;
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

/**
 * The Git routes as the server answers them, for one checkout, from the server's shared fixtures.
 * `requests` keeps every preview, action, undo and ask, and `graphPages` every graph page served.
 */
export const gitBackend = ({
  huge = false,
  expireCursor = false,
  stopped = false,
  status: overrides,
}: GitBackendOptions = {}) => {
  let expired = !expireCursor;
  let status = fixtureStatus(overrides, stopped);
  const requests: { path: string; body: unknown }[] = [];
  const graphPages: string[] = [];
  const graph = huge ? hugeGraph() : smallGraph;

  const act = ({ action }: GitActionRequest) => {
    const paths =
      'selection' in action && 'paths' in action.selection ? action.selection.paths : [];

    if (action.kind === 'stage') status = moved(status, 'unstaged', paths);

    if (action.kind === 'unstage') status = moved(status, 'staged', paths);

    if (action.kind === 'discard')
      status = { ...status, unstaged: status.unstaged.filter(({ path }) => !paths.includes(path)) };

    if (action.kind === 'commit') status = { ...status, staged: [] };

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
    // The server's answer for the ids it was asked about, and nothing for any others.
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
  };

  const handle = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname.startsWith(AVATARS)) return avatarImage(url.pathname.slice(AVATARS.length));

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
