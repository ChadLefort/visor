import { withSections } from '@visor/shared/home/dashboard.fixture';
import { PinPlaceSchema, placePin } from '@visor/shared/home/pin-places';
import type { PinPlace } from '@visor/shared/home/pin-places';
import { PinInputSchema, samePin } from '@visor/shared/home/pins';
import type { PinInput } from '@visor/shared/home/pins';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { NeedDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import { moveProject, MoveProjectSchema } from '@visor/shared/projects/project-order';
import type { ProjectMove } from '@visor/shared/projects/project-order';
import { moveRow, MoveRowSchema } from '@visor/shared/sections/section-order';
import type { RowMove } from '@visor/shared/sections/section-order';

import { archivedBackend } from '~/web/archive/archived-backend.fixture';
import { deliverySettingsFixture, settingsFixture } from '~/web/settings/fixtures.test-utils';
import { answerNeeds } from '~/web/tickets/needs-backend.fixture';

import {
  sidebarArchived,
  sidebarHandoffPulls,
  sidebarLinkedNow,
  sidebarRouteDashboard,
  sidebarRouteIssues,
  sidebarRoutesData,
} from './sidebar-routes-data.fixture';

const TITLE = /^\/api\/tickets\/([^/]+)\/title$/;

const renamedDashboard = (titles: ReadonlyMap<string, string>) =>
  withSections({
    ...sidebarRouteDashboard,
    chats: sidebarRouteDashboard.chats?.map((chat) => ({
      ...chat,
      summary: titles.get(chat.key) ?? chat.summary,
    })),
  });

type Held = {
  held?: Promise<void>;
  linkedHeld?: Promise<void>;
};

export const sidebarRoutesBackend = (query = '', { held, linkedHeld }: Held = {}) => {
  const params = new URLSearchParams(query);
  const titles = new Map<string, string>();

  const data = sidebarRoutesData(params);

  const archived = archivedBackend(sidebarArchived(params), {
    open: sidebarRouteDashboard.chats,
    moreFails: () => params.has('moreFails'),
  });

  let dismissals: Record<string, unknown>[] = [];
  const dismissalRequests: { add?: { key: string }[]; remove?: string[] }[] = [];
  const projectMoves: ProjectMove[] = [];

  const moveProjects = async (request: Request) => {
    const move = MoveProjectSchema.parse(await request.json());

    projectMoves.push(move);

    if (params.has('moveFails')) {
      return Response.json({ error: "Couldn't save the order." }, { status: 500 });
    }

    const projects = data.projects ?? [];
    const pinned = (data.pins ?? []).flatMap((pin) => (pin.kind === 'project' ? [pin.path] : []));

    const next =
      moveProject(
        projects.map(({ path }) => path),
        pinned,
        move,
      ) ?? [];

    data.projects = next.flatMap((path) => projects.find((project) => project.path === path) ?? []);

    return Response.json({ ok: true });
  };

  const rowMoves: RowMove[] = [];
  const pinPlaces: PinPlace[] = [];
  const pinWrites: PinInput[] = [];

  const refused = () => Response.json({ error: "Couldn't save the order." }, { status: 500 });

  const moveRows = async (request: Request) => {
    const move = MoveRowSchema.parse(await request.json());

    rowMoves.push(move);

    if (params.has('moveFails')) return refused();

    data.sections = data.sections && moveRow(data.sections, move);

    return Response.json({ ok: true });
  };

  const placePins = async (request: Request) => {
    const place = PinPlaceSchema.parse(await request.json());

    pinPlaces.push(place);

    if (params.has('moveFails')) return refused();

    data.pins = placePin(data.pins ?? [], place) ?? data.pins;

    return Response.json(data.pins);
  };

  const writePins = async (request: Request) => {
    const input = PinInputSchema.parse(await request.json());
    const rest = (data.pins ?? []).filter((pin) => !samePin(pin, input.pin));

    pinWrites.push(input);
    data.pins = input.pinned ? [...rest, input.pin] : rest;

    return Response.json(data.pins);
  };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;
    const state = params.get('codeState');

    if (request.method === 'POST' && path === '/api/needs/dismissals') {
      const body = (await request.json()) as { add?: { key: string }[]; remove?: string[] };
      const { add = [], remove = [] } = body;

      dismissalRequests.push(body);

      if (params.has('dismissFails')) {
        return Response.json({ error: "Couldn't save the dismissal." }, { status: 500 });
      }

      const at = new Date().toISOString();
      const changed = new Set([...remove, ...add.map((item) => item.key)]);

      dismissals = [
        ...add.map((item) => ({ ...item, at })),
        ...dismissals.filter((item) => !changed.has(String(item.key))),
      ];

      return Response.json(dismissals);
    }

    if (request.method === 'POST' && path === '/api/projects/move') return moveProjects(request);

    if (request.method === 'POST' && path === '/api/sections/move') return moveRows(request);

    if (request.method === 'POST' && path === '/api/pins/place') return placePins(request);

    if (request.method === 'POST' && path === '/api/pins') return writePins(request);

    const archive = archived.handle(request);

    if (archive) return archive;

    if (
      (state === 'folders-loading' && path === '/api/code/folders') ||
      (state === 'tree-loading' && path === '/api/code/tree')
    ) {
      return new Promise<Response>(() => {});
    }

    const renamed = request.method === 'POST' ? TITLE.exec(path)?.[1] : undefined;

    if (renamed) {
      return request.json().then(({ title }: { title: string }) => {
        titles.set(renamed, title);

        return Response.json(renamedDashboard(titles).chats?.find((chat) => chat.key === renamed));
      });
    }

    if (request.method === 'GET' && path === '/api/dashboard' && titles.size) {
      return Response.json(renamedDashboard(titles));
    }

    if (request.method === 'GET' && path === '/api/dashboard' && held) {
      return held.then(() => Response.json(data));
    }

    if (request.method === 'GET' && path === '/api/link/now') {
      return (linkedHeld ?? Promise.resolve()).then(() =>
        Response.json(params.has('empty') ? [] : sidebarLinkedNow),
      );
    }

    // Answers as loading until the page's own read lands, as the server does.
    const needs = await answerNeeds(request, () => ({
      dashboard: {
        ...(titles.size ? renamedDashboard(titles) : data),
        needDismissals: dismissals as NeedDismissal[],
      },
      linked: (linkedHeld ?? Promise.resolve()).then(() =>
        params.has('empty') ? [] : sidebarLinkedNow,
      ),
      issues: sidebarRouteIssues(params),
      ...(params.has('handoffs')
        ? { pulls: sidebarHandoffPulls, board: deliverySettingsFixture.settings.jiraBoard }
        : { board: DEFAULT_JIRA_BOARD }),
    }));

    if (needs) return needs;

    if (request.method === 'GET' && path === '/api/settings') return Response.json(settingsFixture);

    if (request.method === 'GET' && path === '/api/jira/assigned') {
      return Response.json(data.jira.candidates ?? []);
    }

    if (path.startsWith('/api/')) {
      return Response.json({ error: 'No live services in this fixture' }, { status: 404 });
    }
  };

  return {
    handleRequest,
    titles,
    archiveRequests: archived.requests,
    dismissals: () => dismissals,
    dismissalRequests,
    projectMoves,
    rowMoves,
    pinPlaces,
    pinWrites,
  };
};
