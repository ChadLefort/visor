import { getLogger } from '@logtape/logtape';
import { LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';
import { EXTENSION_CLIENT_PATH } from '@visor/shared/browser/browser-extension-client';
import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';
import { EDITOR_API_ROOT } from '@visor/shared/code/paths';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { GIT_API_ROOT } from '@visor/shared/git/git';
import { linkedPullUrls } from '@visor/shared/home/dashboard';
import { isApiPath } from '@visor/shared/navigation/web-shell';
import { isLoopbackAddress } from '@visor/shared/network';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { defineMiddleware } from 'hono/handler';

import { apiHeaders, failure, jsonVersions, requestLog } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { createKeyedRoutes } from '~/server/api/keyed-routes';
import { readSyntaxTheme } from '~/server/appearance/appearance';
import { createAppearanceRoutes } from '~/server/appearance/route';
import { createArchiveRoutes } from '~/server/archive/route';
import {
  handleLocalLaunch,
  LOCAL_LAUNCH_COMPLETE_PATH,
} from '~/server/auth/launch/local-launch-route';
import type { OwnerSession } from '~/server/auth/principal';
import { requestPolicy, transportHeaders } from '~/server/auth/request-policy';
import { createAuthRoutes } from '~/server/auth/route';
import type { ProfileAuthentication } from '~/server/auth/service';
import { createBackupRoutes } from '~/server/backups/route';
import { createBeszelRoutes } from '~/server/beszel/route';
import { botOverview } from '~/server/bot/overview';
import { createBotRoutes } from '~/server/bot/route';
import {
  createExtensionClientRoutes,
  createExtensionOwnerRoutes,
} from '~/server/browser-extension/route';
import { createConversationBrowserRoutes } from '~/server/browser/conversation-route';
import { createBrowserRelayRoutes } from '~/server/browser/native-relay-route';
import { createPaneCheckRoutes } from '~/server/browser/relay/check-route';
import { createBrowserRoutes } from '~/server/browser/route';
import { createCalendarRoutes } from '~/server/calendar/route';
import { createFlowRoutes } from '~/server/chats/flow-route';
import { createProjectRoutes } from '~/server/chats/project-route';
import { createChatRemovalRoutes, createChatRoutes } from '~/server/chats/route';
import { createCodeChangeRoutes } from '~/server/code/changes-route';
import { createEditDiffRoutes } from '~/server/code/edit-diff';
import { createHighlightRoutes } from '~/server/code/highlight';
import { createCopilotServerRoutes } from '~/server/code/lsp/copilot-route';
import { createLspRoutes } from '~/server/code/lsp/route';
import { createCodeRoutes } from '~/server/code/route';
import { knownKey, TICKET } from '~/server/conversations/paths';
import { createCouncilListRoutes } from '~/server/council/route';
import { createCronRoutes } from '~/server/crons/route';
import { createEvents } from '~/server/dashboard/events';
import type { Events } from '~/server/dashboard/events';
import { createDashboardRoutes } from '~/server/dashboard/route';
import { createDeployRoutes } from '~/server/deploy/route';
import { createDeviceRoutes } from '~/server/devices/route';
import { createDirectoryRoutes } from '~/server/directories/route';
import { createDiscordRoutes } from '~/server/discord/route';
import { createErrorReportsRoutes } from '~/server/error-reports/route';
import { createFrameClientRoutes, createFrameOwnerRoutes } from '~/server/frame/route';
import { createGitRoutes } from '~/server/git/route';
import { createGithubImageRoutes, createGithubRoutes } from '~/server/github/route';
import { createGoogleRoutes } from '~/server/google/route';
import { createHeartbeatRoutes } from '~/server/heartbeat/route';
import { createHomeAssistantRoutes } from '~/server/home-assistant/route';
import { createHomepageRoutes } from '~/server/homepage/route';
import { createImmichRoutes } from '~/server/immich/route';
import {
  createCouncilFileRoutes,
  createInstructionsRoutes,
  createProjectInstructionsRoutes,
  createSubagentFileRoutes,
} from '~/server/instructions/route';
import { createInstalledToolsRoutes } from '~/server/integrations/installed-tools-route';
import { createTicketLinkRoutes } from '~/server/integrations/ticket-links-route';
import { createAssignedRoutes, createTicketAdmissionRoutes } from '~/server/jira/assigned-route';
import { createJiraImageRoutes, createJiraRoutes } from '~/server/jira/route';
import { createKeybindingRoutes } from '~/server/keybindings/route';
import { createLinkRoutes } from '~/server/link/route';
import { createBackgroundRoutes } from '~/server/local-backend/background-route';
import { forgetEnvironmentOnSignOut } from '~/server/local-backend/environment-copy';
import { createLocalTaskRoutes } from '~/server/local-tasks/route';
import { createMcpClientRoutes } from '~/server/mcp/clients-route';
import { createMcpRoute } from '~/server/mcp/route';
import { createMemoryRoutes } from '~/server/memory/route';
import { createAgentDefinitionRoutes, createModelRoutes } from '~/server/models/route';
import { createNeedsRoutes } from '~/server/needs/route';
import { createUpdateRoutes } from '~/server/new-release/route';
import { createNoticeRoutes } from '~/server/notices/route';
import { createPiForkRoutes } from '~/server/pi-handoff/route';
import { createPinRoutes } from '~/server/pins/route';
import { createPlanningRoutes } from '~/server/planning/route';
import { createPushRoutes } from '~/server/push/route';
import { createRepositoryRoutes } from '~/server/repositories/route';
import { createRexRoutes } from '~/server/rex/route';
import type { Application } from '~/server/runtime/application.ts';
import type { Config } from '~/server/runtime/config.ts';
import { createSectionRoutes } from '~/server/sections/route';
import { createSessionRechecks } from '~/server/session-rechecks/rechecks';
import type { SessionRechecks } from '~/server/session-rechecks/rechecks';
import { createSettingsRoutes } from '~/server/settings/route';
import { createCapabilityRoutes, createSetupRoutes } from '~/server/setup/route';
import { sharingClient } from '~/server/sharing/client-header';
import { createSharingRoutes } from '~/server/sharing/route';
import { createSiteRoutes } from '~/server/sites/route';
import { createSpeechRoutes } from '~/server/speech/route';
import { createStorageRoutes } from '~/server/storage/route';
import { createStreamRoutes } from '~/server/streams/route';
import { createTerminalRoutes } from '~/server/terminals/route';
import { createTodoRoutes } from '~/server/todos/route';
import { createUploadRoutes } from '~/server/uploads/route';
import { createUsageHistoryRoutes } from '~/server/usage-history/route';
import { createVaultRoutes } from '~/server/vault/route';
import { createGuestRoutes } from '~/server/vm-visors/guest-route';
import { vmChats, vmChatsInBody, vmCode } from '~/server/vm-visors/middleware';
import { createVmChatRoutes } from '~/server/vm-visors/route';
import { createVmRoutes } from '~/server/vms/route';
import { createPaneHostRoutes } from '~/server/window-panes/route';
import { mermaidScriptResponse } from '~/server/workflow/artifacts';
import { createTicketRoutes } from '~/server/workflow/route';
import { createWorkspaceRoutes } from '~/server/workspaces/route';

const logger = getLogger(['visor', 'api']);

const discardBody = (request: Request) => {
  if (request.body && !request.body.locked) {
    void request.body.cancel().catch(() => {
      // A refused request may already have an aborted or closed body.
    });
  }
};

type AuthRoutes = ReturnType<typeof createAuthRoutes>;

type ApiContext = {
  app: Application;
  config: Config;
  auth: ProfileAuthentication;
  streams: Set<() => void>;
  reads: Set<Promise<void>>;
  controllers: Set<AbortController>;
  operations: Map<Promise<Response>, string>;
  finishes: WeakMap<Request, () => void>;
  kept: WeakSet<Request>;
  authRoutes: AuthRoutes;
  rechecks: SessionRechecks;
  closed: boolean;
};

const authenticated = async (context: ApiContext, request: Request) => {
  try {
    return (
      !context.closed &&
      (await context.rechecks.check(request, async () =>
        Boolean(await context.auth.session(request.headers, request.signal)),
      ))
    );
  } catch {
    return false;
  }
};

const authorized = (context: ApiContext, request: Request, session: OwnerSession) => async () => {
  if (context.closed || request.signal.aborted) return false;

  return context.rechecks.check(request, async () => {
    const current = await context.auth.session(request.headers, request.signal);

    return current?.sessionId === session.sessionId && current.owner.id === session.owner.id;
  });
};

const closeStreams = (streams: Set<() => void>) => {
  for (const close of streams) close();
};

// The LAN proxy runs in this process and names the client it passes along; nothing else can,
// since the name must arrive on loopback with this process's secret.
const clientAddress = (request: Request, address: string) =>
  (isLoopbackAddress(address) && sharingClient(request.headers)) || address;

const gate = (reject: (request: Request, origin: string) => Response | undefined, config: Config) =>
  defineMiddleware(async (c, next) => {
    const rejected = reject(c.req.raw, config.origin);

    if (rejected) return rejected;

    await next();
  });

const signedIn = (context: ApiContext) =>
  defineMiddleware<ApiEnv>(async (c, next) => {
    const request = c.req.raw;

    if (!isApiPath(new URL(request.url).pathname)) return c.notFound();

    const session = await context.auth.session(request.headers, request.signal);

    if (!session) return c.json({ error: 'Sign in to control agents.' }, 401);

    context.rechecks.passed(request);
    c.set('session', session);
    c.set('authorized', authorized(context, request, session));
    await next();
  });

type Hooks = (c: Context<ApiEnv>) => StreamHooks;

const conversationRoutes = (app: Application, events: Events) =>
  new Hono<ApiEnv>()
    .route('/', createAssignedRoutes(app.jira))
    .route('/', createAgentDefinitionRoutes(app.models))
    .route('/', createCouncilListRoutes(app))
    .route('/', createProjectRoutes(app.projects))
    .route(
      '/',
      createChatRoutes({
        createChat: app.chats.createChat,
        runsIn: app.vmVisors.runsIn.read,
        inVm: app.vmVisors.holds,
        vmOf: app.vmVisors.vmOf,
        snapshot: app.conversations.snapshot,
        vmFor: app.chats.vmFor,
        instances: (vm) => mentionInstances(app.link.view(), vm),
        models: app.models.availableModels,
        projects: async () => (await app.projects.readProjects()).map(({ path }) => path),
        definitions: (project) => app.models.agentDefinitions(undefined, project),
      }),
    )
    .route('/', createTicketAdmissionRoutes(app.jira))
    .route('/', createVmChatRoutes(app.vmVisors))
    .use(`${TICKET}/*`, knownKey, vmChats(app.vmVisors))
    .route('/', createPiForkRoutes(app.piFork))
    .route('/', createTicketLinkRoutes(app.ticketLinks))
    .route('/', createTicketRoutes(app, events.snapshot))
    .route('/', createWorkspaceRoutes(app.workspaces))
    .route('/', createConversationBrowserRoutes(app.browser))
    .route('/', createChatRemovalRoutes(app.chats))
    .route('/', createFlowRoutes(app.conversations));

export type ConversationsApp = ReturnType<typeof conversationRoutes>;

const settingsRoutes = (app: Application, auth: ProfileAuthentication, authRoutes: AuthRoutes) =>
  new Hono<ApiEnv>()
    .route('/', createSettingsRoutes({ actions: app.settings, auth }))
    .route(
      '/',
      createRepositoryRoutes(
        async () => (await app.projects.readProjects()).map(({ path }) => path),
        app.repositoryProvider,
        app.jira.findTicket,
      ),
    )
    .route('/', createDirectoryRoutes(app.folders.rules))
    .route('/', createErrorReportsRoutes(app.errorReports))
    .route('/', createModelRoutes(app.models))
    .route('/', createUsageHistoryRoutes(app.usageHistory))
    .route(
      '/',
      createCapabilityRoutes({
        read: app.setup.capabilities,
        setSkillSlashOnly: app.setup.setSkillSlashOnly,
      }),
    )
    .route('/', createSetupRoutes(app.setup))
    .route('/', createMemoryRoutes(app.memory))
    .route('/', createInstructionsRoutes(app.instructions))
    .route(
      '/',
      createProjectInstructionsRoutes(async () =>
        (await app.projects.readProjects()).map(({ path }) => path),
      ),
    )
    .route('/', createSubagentFileRoutes(app.subagentFiles))
    .route('/', createCouncilFileRoutes(app.councilFiles))
    .route('/', createPinRoutes(app.pins))
    .route('/', createSectionRoutes(app.sections))
    .on(
      'POST',
      ['/conversations/seen', '/conversations/snooze', '/conversations/archive'],
      vmChatsInBody(app.vmVisors),
    )
    .route('/', createArchiveRoutes(app.context, app.archived, app.conversationKeys))
    .route('/', createAppearanceRoutes(app.settings.appearance))
    .route('/', createKeybindingRoutes(app.context))
    .route('/', createNoticeRoutes(app.notices))
    .route('/', createDiscordRoutes(app.discord))
    .route('/', createBackgroundRoutes(app.background))
    .route('/', createHeartbeatRoutes(app.heartbeat))
    .route(
      '/',
      createBotRoutes(async () => {
        const [heartbeat, crons, { chats }] = await Promise.all([
          app.heartbeat.history(),
          app.crons.listCrons(),
          app.dashboardConversations(),
        ]);

        return botOverview({ heartbeat, crons, chats: chats ?? [] }, Date.now());
      }),
    )
    .route('/', createVaultRoutes(app.vault))
    .route('/', createGoogleRoutes(app.google))
    .route('/', createHomeAssistantRoutes(app.homeAssistant))
    .route('/', createImmichRoutes(app.immich))
    .route('/', createBeszelRoutes(app.beszel))
    .route('/', createFrameOwnerRoutes(app.frame))
    .route('/', createHomepageRoutes(app.homepage))
    .route('/', createLinkRoutes(app.link, app.instances, app.pairing))
    .route('/', createUpdateRoutes(app.updates))
    .route('/', createSharingRoutes(app.sharing))
    .route('/', createBackupRoutes(app.backups))
    .route('/', createStorageRoutes(app.storage))
    .route('/', createMcpClientRoutes(app.mcpTokens.clients, authRoutes.confirmPassword));

const workRoutes = (app: Application, hooks: Hooks) =>
  new Hono<ApiEnv>()
    .route('/', createExtensionOwnerRoutes(app.browserExtension))
    .route('/', createBrowserRoutes(app.browser))
    .route('/', createBrowserRelayRoutes(app.browserRelay, hooks))
    .route('/', createSiteRoutes(app.sites))
    .route('/', createDeviceRoutes(app.devices, hooks))
    .route('/', createPushRoutes(app.push, hooks))
    .route('/', createSpeechRoutes(app.speech, app.context))
    .route('/', createCopilotServerRoutes(app.copilot))
    .route('/', createUploadRoutes(app.uploads))
    .route('/', createLocalTaskRoutes(app.localTasks))
    .route('/', createCronRoutes(app.crons))
    .route('/', createTodoRoutes(app.todos))
    .route(
      '/',
      createCalendarRoutes(app.calendar, async (owner, context) => {
        const [{ tickets, chats }, todos, crons] = await Promise.all([
          app.dashboardConversations(),
          app.todos.listTodos(owner, context),
          app.crons.listCrons(),
        ]);

        return { tickets, chats, todos, crons };
      }),
    )
    .use('/planning/:key', vmChats(app.vmVisors))
    .route('/', createPlanningRoutes(app.planning))
    .use('/terminals/:id/*', vmChats(app.vmVisors, 'id'))
    .route('/', createTerminalRoutes(app, app.terminals, hooks, app.terminalChat, app.code.allowed))
    .route(
      '/',
      createRexRoutes(
        app.rex,
        hooks,
        app.agents,
        app.terminalChat,
        app.code.allowed,
        app.agentPanes.list,
      ),
    )
    .route('/', createPaneHostRoutes(app.paneHosts, hooks))
    .route('/', createInstalledToolsRoutes(app.installedTools))
    .route('/', createVmRoutes(app.vms))
    .route('/', createDeployRoutes(app))
    .route('/', createGithubImageRoutes(app.panels))
    .route('/', createJiraImageRoutes(app.panels))
    .route(
      '/',
      createGithubRoutes(
        app.panels,
        () => app.needs.forget('pulls'),
        async () => linkedPullUrls(await app.dashboardConversations()),
      ),
    )
    .route(
      '/',
      createJiraRoutes(app.panels, () => app.needs.forget('issues'), {
        loginChanged: () => app.needs.forget('issues', 'clear'),
        assignmentChanged: () => app.jira.syncAssigned(),
        started: async (key) => (await app.jira.boardKeys()).has(key),
      }),
    );

const codeRoutes = (app: Application, hooks: Hooks) =>
  new Hono<ApiEnv>()
    .use(vmCode(app.vmVisors))
    .route('/', createLspRoutes(app.code, app.lspSessions, hooks, app.languageServer))
    .route('/', createCodeChangeRoutes(app.code, hooks))
    .route(
      '/',
      createHighlightRoutes(() => readSyntaxTheme(app.settings.appearance)),
    )
    .route('/', createEditDiffRoutes())
    .route('/', createCodeRoutes(app.code, app.vmVisors.directories));

const mountPublic = (api: Hono<ApiEnv>, context: ApiContext) => {
  const { app, auth, config } = context;

  const launch = defineMiddleware(async (c, next) => {
    const response = await handleLocalLaunch(c.req.raw, auth, config.origin);

    if (response) return response;

    await next();
  });

  api.route(
    '/',
    createMcpRoute(app.agentMcp, {
      origin: config.origin,
      tokens: app.mcpTokens,
      finish: (request) => context.finishes.get(request),
    }),
  );
  api.all(LOCAL_LAUNCH_PATH, launch);
  api.all(LOCAL_LAUNCH_COMPLETE_PATH, launch);

  api.use(gate(requestPolicy.host, config));
  api.route(EXTENSION_CLIENT_PATH, createExtensionClientRoutes(app.browserExtension));
  // A pane sent here is a cross-site navigation, which the gates below would answer with a page.
  api.route('/', createPaneCheckRoutes());
  // OIDC callbacks and mobile handoff arrive from the identity provider with sec-fetch-site: cross-site.
  api.route('/', context.authRoutes.crossSiteApp);
  // A diagram artifact's opaque origin loads this cross-site, with no session.
  api.get(MERMAID_SCRIPT_PATH, () => mermaidScriptResponse());
  api.use(gate(requestPolicy.foreignOrigin, config));

  api.route(
    '/',
    createKeyedRoutes(app, (request) => ({
      streams: context.streams,
      finish: context.finishes.get(request),
    })),
  );
  api.use(gate(requestPolicy.crossOrigin, config));
  api.route(
    '/',
    createFrameClientRoutes(
      app.frame,
      (request, authorized) => {
        context.kept.add(request);

        return {
          streams: context.streams,
          authorized,
          finish: context.finishes.get(request),
        };
      },
      async (request) =>
        context.closed
          ? undefined
          : (await context.auth.session(request.headers, request.signal))?.sessionId,
    ),
  );
  api.route('/', context.authRoutes.app);
};

const createApi = (context: ApiContext) => {
  const { app, auth, streams, reads, finishes, kept } = context;
  const api = new Hono<ApiEnv>();

  const streamed = {
    streams,
    reads,
    authenticated: (request: Request) => authenticated(context, request),
    finish: (request: Request) => finishes.get(request),
  };

  const events = createEvents({ app, ...streamed });

  const hooks: Hooks = (c) => {
    kept.add(c.req.raw);

    return {
      streams,
      authorized: c.var.authorized,
      finish: finishes.get(c.req.raw),
    };
  };

  api.onError(failure);
  api.notFound(() => json(404, { error: 'Endpoint not found.' }));
  api.use(requestLog, apiHeaders, jsonVersions);
  mountPublic(api, context);

  api.use(signedIn(context));
  api.route(
    '/api',
    createStreamRoutes(hooks, (request, address) => admit(context, api, request, address)),
  );
  api.route('/api', createDashboardRoutes(app, events));
  api.route(
    '/api',
    createNeedsRoutes(app.needs, {
      commits: () => app.commits.settled + app.link.linkedChanges(),
      wake: app.watchCommits,
      watch: app.link.watchLinked,
      ...streamed,
    }),
  );
  api.route('/api', settingsRoutes(app, auth, context.authRoutes));

  if (app.chats.forHost) api.route('/api', createGuestRoutes(app.chats.forHost));

  api.route('/api', workRoutes(app, hooks));
  api.route(EDITOR_API_ROOT, codeRoutes(app, hooks));
  api.use(`${GIT_API_ROOT}/*`, vmCode(app.vmVisors));
  api.route(GIT_API_ROOT, createGitRoutes(app.git));
  api.route('/api', conversationRoutes(app, events));

  return api;
};

type Api = ReturnType<typeof createApi>;

const handle = async (context: ApiContext, api: Api, request: Request, address: string) => {
  if (context.closed) return json(503, { error: 'Dashboard is shutting down.' });

  return api.fetch(request, { address: clientAddress(request, address) });
};

const admitRequest = ({ controllers, finishes }: ApiContext, request: Request, address: string) => {
  const controller = new AbortController();
  const abort = () => controller.abort();

  request.signal.addEventListener('abort', abort, { once: true });

  if (request.signal.aborted) abort();

  controllers.add(controller);

  // Bun tees Request(Request) bodies, leaving an uncancelled original branch. Hono runs HEAD as
  // GET, but no API route answers HEAD, so it goes in as OPTIONS, a method none answers either.
  const admitted = new Request(request.url, {
    method: request.method === 'HEAD' ? 'OPTIONS' : request.method,
    headers: transportHeaders(request.headers, clientAddress(request, address)),
    body: request.body,
    signal: controller.signal,
  });

  const finish = () => {
    discardBody(request);
    controllers.delete(controller);
    request.signal.removeEventListener('abort', abort);
    finishes.delete(admitted);
  };

  finishes.set(admitted, finish);

  return { admitted, finish };
};

const MAX_OPERATIONS = 256;

// High enough for every device behind the owner's own proxy, which share its address.
const MAX_PER_CLIENT = 64;

const tooBusy = (operations: ApiContext['operations'], client: string) =>
  operations.size >= MAX_OPERATIONS ||
  (!isLoopbackAddress(client) &&
    [...operations.values()].filter((other) => other === client).length >= MAX_PER_CLIENT);

const admit = async (context: ApiContext, api: Api, request: Request, address = 'unknown') => {
  const { operations } = context;
  const client = clientAddress(request, address);

  if (context.closed || tooBusy(operations, client)) {
    discardBody(request);

    return json(503, {
      error: context.closed
        ? 'Dashboard is shutting down.'
        : 'The service is busy. Try again shortly.',
    });
  }

  const { admitted, finish } = admitRequest(context, request, address);
  const ended = context.rechecks.admitted(admitted);
  const operation = handle(context, api, admitted, address);

  operations.set(operation, client);
  let streaming = false;

  try {
    const response = await operation;

    streaming =
      response.headers.get('Content-Type') === 'text/event-stream' || context.kept.has(admitted);

    return response;
  } finally {
    ended();
    operations.delete(operation);

    if (!streaming) finish();
  }
};

const closeApi = async (context: ApiContext) => {
  context.closed = true;

  for (const controller of context.controllers) controller.abort();

  closeStreams(context.streams);
  context.authRoutes.clearAttempts();
  await Promise.allSettled([...context.operations.keys(), ...context.reads]);
};

export const createApiHandler = (app: Application, config: Config, auth: ProfileAuthentication) => {
  const streams = new Set<() => void>();

  const closeAll = () => {
    closeStreams(streams);
    app.sites.endSessions();
  };

  const stopHearing = auth.onPasswordChanged(() => {
    app.sites.endSessions();
    app.endRemovedMcpClients();
    app.push.forgetDevices().catch((error: unknown) => {
      logger.error('The devices that get notifications could not be forgotten: {error}', { error });
    });
  });

  let closing: Promise<void> | undefined;

  const context: ApiContext = {
    app,
    config,
    auth,
    streams,
    reads: new Set(),
    controllers: new Set(),
    operations: new Map(),
    finishes: new WeakMap(),
    kept: new WeakSet(),
    authRoutes: createAuthRoutes({
      auth,
      authenticated: (request) => authenticated(context, request),
      closeStreams: closeAll,
      signedOut: () => void forgetEnvironmentOnSignOut(),
      publicOrigins: () => app.sharing.trustedOrigins(),
    }),
    rechecks: createSessionRechecks(),
    closed: false,
  };

  const api = createApi(context);

  return {
    fetch: (request: Request, address?: string) => admit(context, api, request, address),
    close: () => {
      stopHearing();

      return (closing ??= closeApi(context));
    },
  };
};
