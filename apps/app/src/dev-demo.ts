import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME, WEB_MAC_APP } from '@visor/shared/build/desktop-runtime';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import { DEMO_IDLE, demoBanner } from '@visor/testing/demo/demo-output';
import {
  forgetOwnerEnvironment,
  isolatedHome,
  sealConnections,
} from '@visor/testing/isolation/isolation';

import { killWithGrace } from '~/lib/processes/process-termination.server';
import { AWAY } from '~/server/push/desk';
import { bundleEnvironment } from '~/server/runtime/app-bundle';

import { DEMO_USAGE, demoArguments } from './demo/arguments';
import { moveClock } from './demo/clock';
import { demoIdle, demoUntil } from './demo/idle';

// Parsed before anything starts, so help or a mistyped flag never takes the demo's port.
const options = (() => {
  try {
    return demoArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${DEMO_USAGE}`);
    process.exit(2);
  }
})();

if (options.help) {
  console.log(DEMO_USAGE);
  process.exit(0);
}

const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-demo-')));
let stopChrome: (() => Promise<void>) | undefined;
let stopSite: (() => Promise<unknown>) | undefined;
let stopRuntime: (() => Promise<void>) | undefined;
const stops: (() => Promise<void>)[] = [];
let cleaning: Promise<void> | undefined;

const cleanup = () =>
  (cleaning ??= (async () => {
    await Promise.allSettled([
      stopChrome?.(),
      stopSite?.(),
      stopRuntime?.(),
      ...stops.map((stop) => stop()),
    ]);
    await rm(root, { recursive: true, force: true });
  })());

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void cleanup().finally(() => process.exit(0)));
}

// oxlint-disable-next-line visor/comments -- bench protocol reads this line after SIGUSR2
// The bench asks for the demo's memory with SIGUSR2 and reads this line. A full collection first
// makes the number follow what the demo keeps rather than when its collector last ran.
process.on('SIGUSR2', () => {
  Bun.gc(true);
  console.log(`bench memory: ${process.memoryUsage().rss}`);
});

try {
  const home = join(root, 'home');
  const agentDir = join(home, '.pi/agent');

  const {
    open,
    fresh,
    desktop,
    linked,
    jira,
    longChat,
    heavyChat,
    shapedChats,
    longLists,
    terminalColors,
    codeFiles,
    realChat,
    sealed,
    playedTerminal,
    sitePort,
    tokensPerSecond,
    openTicket,
    needsStory,
    splitParts,
    vmChat,
    sidebarStory,
  } = options;

  // `--port 0` takes a free port from the system, held until the server binds it, so nothing else
  // can take it meanwhile; the origin has to be known before then, for the profile.
  const reserved =
    options.port === 0
      ? Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } })
      : undefined;

  const PORT = reserved?.port ?? options.port;

  // Before the runtime loads, so the server, its stamps and the seeds all read the moved clock.
  if (options.clock !== undefined) moveClock(options.clock - Date.now());

  const startedAt = options.now ?? Date.now();

  // oxlint-disable-next-line visor/comments -- owner shell exports REX_SERVER for a real Rex
  // The demo keeps only what a test run would of the owner's environment, and the addresses of a
  // Sentry project of its own that a run trying error reports names. A throwaway Rex, as the
  // iPhone's terminal tests attach, comes as DEMO_REX_SERVER, since the owner's shell exports
  // REX_SERVER for his real one.
  const own = Object.entries(process.env).filter(([name]) => name.startsWith('VISOR_SENTRY_DSN_'));

  const fixtureRex = options.rexFixture
    ? await (await import('./demo/rex')).startDemoRex(home)
    : undefined;

  if (fixtureRex) stops.push(() => fixtureRex[Symbol.asyncDispose]());

  // A sealed demo reaches no real Rex, whose terminals are shells on this Mac.
  const rex =
    (fixtureRex && `unix://${fixtureRex.socket}`) ??
    (sealed ? undefined : process.env.DEMO_REX_SERVER);

  forgetOwnerEnvironment();
  Object.assign(process.env, Object.fromEntries(own), rex ? { REX_SERVER: rex } : {});

  Object.assign(process.env, {
    ...isolatedHome(home),
    PI_CODING_AGENT_DIR: agentDir,
    GIT_AUTHOR_NAME: 'Chell Johnson',
    GIT_AUTHOR_EMAIL: 'chell.johnson@aperture.example',
    GIT_COMMITTER_NAME: 'Chell Johnson',
    GIT_COMMITTER_EMAIL: 'chell.johnson@aperture.example',
    ...bundleEnvironment({ skills: join(root, 'bundled-skills') }),
  });

  // The demo's own fixture servers, the only ones a sealed demo reaches, added as each starts.
  const fixtureServers = new Set<number | string>(fixtureRex ? [fixtureRex.socket] : []);

  if (linked) fixtureServers.add(PORT);

  // Before anything else loads, so nothing holds the unsealed fetch.
  if (sealed) sealConnections(() => fixtureServers);

  // Imported after HOME changes so nothing resolves the owner's real profile.
  const runtime = await import('./server/runtime/runtime.server');

  stopRuntime = runtime.closeRuntime;

  const [
    { sharedProfilePaths },
    { hashKey },
    { prepareLocalProfile },
    { defaultSettings },
    { createSecretRows },
    { parseNewChat },
    { DEMO_MARKER },
    { DEMO_CI_JOBS, demoCiRunner },
    { demoCliCapabilities, demoCliInUse, demoDeploy },
    { createDemoGithub },
    { demoGitAvatars },
    { DEMO_JIRA_SITE },
    { createDemoJira },
    { createDemoGh },
    { DEMO_GITHUB_JOBS },
    { DEMO_JIRA_BOARD },
    { DEMO_MODEL, createDemoModels },
    { seedPlanning, seedSnoozed },
    { createDemoHome },
    { createDemoGoogle },
    { createDemoBeszel },
    { createDemoResponder, demoScenarios },
    { OPEN_TICKET, OPEN_TICKET_PULL, createBoardPreview, demoScreen },
    { demoStories },
    { createPartMachines },
    { createDemoVmVisors },
    { createDemoBundledSkills, createDemoSkills },
    { createDemoMcp },
    { installDemoAgent },
    { startDemoSite },
    { startDemoSites },
    {
      ageDemoWorktrees,
      createDemoRepository,
      createSideRepository,
      demoManagedCli,
      demoRepositoryProvider,
      shareChamberMockup,
    },
    { createDemoSetup },
    { createDemoDevices },
    { answerAsMachines, demoLinkedSecrets, tellChanged },
    { demoMdnsTools },
    { seedLongChat },
    { LONG_LIST_ROWS, seedLongLists },
    { seedHeavyChat },
    { seedShapedChats },
    { seedTerminalColorsChat },
    { seedRealChat },
    { seedUsageHistory },
    { playedChatShell, sealedOverrides, sealedSettings },
    { CHROME },
  ] = await Promise.all([
    import('./server/database/profile-paths'),
    import('./server/auth/key-hash'),
    import('./server/auth/profiles/prepared-profile'),
    import('./server/settings/settings'),
    import('./server/database/secret-rows'),
    import('./server/chats/actions'),
    import('./demo/desktop-home'),
    import('./demo/ci'),
    import('./demo/deploy'),
    import('./demo/github'),
    import('./demo/avatars'),
    import('./demo/jira/issues'),
    import('./demo/jira/jira'),
    import('./demo/pulls/gh'),
    import('./demo/runs/runs'),
    import('./demo/jira-boards'),
    import('./demo/models'),
    import('./demo/planning'),
    import('./demo/home-assistant'),
    import('./demo/google'),
    import('./demo/beszel'),
    import('./demo/script'),
    import('./demo/open-ticket'),
    import('./demo/stories/stories'),
    import('./demo/split-parts/machines'),
    import('./demo/vm-chat/vm-visor'),
    import('./demo/skills'),
    import('./demo/mcp'),
    import('./demo/agents'),
    import('./demo/chamber-site/site'),
    import('./demo/sites'),
    import('./demo/workspace'),
    import('./demo/setup'),
    import('./demo/devices'),
    import('./demo/linked'),
    import('./demo/nearby'),
    import('./demo/long-chat'),
    import('./demo/long-lists'),
    import('./demo/heavy-chat/history'),
    import('./demo/shaped-chat/seed'),
    import('./demo/terminal-colors'),
    import('./demo/real-chat/seed'),
    import('./demo/usage-history'),
    import('./demo/sealed'),
    import('@visor/testing/browser/chrome'),
  ]);

  const startChrome = async () => {
    if (!existsSync(CHROME)) return;

    const profileDirectory = join(root, 'chrome');

    const child = Bun.spawn(
      [
        CHROME,
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDirectory}`,
        '--no-first-run',
        '--no-default-browser-check',
        // A fresh profile otherwise asks the macOS Keychain for Chrome Safe Storage.
        '--use-mock-keychain',
        '--password-store=basic',
        ...(open ? [] : ['--headless=new']),
        'about:blank',
      ],
      { env: process.env, stdout: 'ignore', stderr: 'ignore' },
    );

    const stop = async () => {
      const timer = killWithGrace((signal) => child.kill(signal), 5000);

      try {
        await child.exited;
      } finally {
        clearTimeout(timer);
      }
    };

    stopChrome = stop;

    // oxlint-disable-next-line visor/comments -- Chrome's DevToolsActivePort file
    // Chrome writes the port it took on this file's first line once DevTools listens.
    const activePort = Bun.file(join(profileDirectory, 'DevToolsActivePort'));

    for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt += 1) {
      const port = /^(\d+)\n/.exec(await activePort.text().catch(() => ''))?.[1];

      if (port) return { endpoint: `http://127.0.0.1:${port}` };

      await Bun.sleep(250);
    }

    await stop();
  };

  // oxlint-disable-next-line visor/comments
  // The repository sits in the demo HOME, as the owner's would, outside its hidden directories, where
  // Visor's data and Pi's fork storage live, so it can be a project.
  const repository = join(home, 'development', 'test-chambers');

  const stories = demoStories(options, repository);

  // A sealed demo's Chrome would open any page, a file on this Mac included, for whoever reaches it.
  const chrome = desktop || !options.chrome || sealed ? undefined : await startChrome();

  await mkdir(repository, { recursive: true });
  await createDemoRepository(repository, {
    codeFiles,
    chamberNotes: longLists ? LONG_LIST_ROWS : 0,
    files: stories.files,
  });

  const board = openTicket ? createBoardPreview(repository) : undefined;
  const site = startDemoSite(join(repository, 'styles/site.css'), sitePort, board);
  const sites = startDemoSites();

  stopSite = () => {
    board?.stop();

    return Promise.all([site.stop(true), sites.stop()]);
  };

  for (const port of [site.port, ...sites.servers.map((server) => server.port)]) {
    if (port) fixtureServers.add(port);
  }

  const turrets = join(home, 'development', 'turret-calibration');
  const sideProjects: string[] = [];

  for (const [name, files] of Object.entries(stories.projects)) {
    const path = join(home, 'development', name);

    await createSideRepository(path, files);
    sideProjects.push(path);
  }

  await createDemoSkills(join(home, '.agents/skills'), fresh);
  await createDemoBundledSkills(join(root, 'bundled-skills'));
  await createDemoMcp({ agentDir, home });
  await installDemoAgent(home);

  const origin = `http://127.0.0.1:${PORT}`;

  const work = splitParts
    ? await createPartMachines(repository, root, (machine) => tellChanged(machine, origin))
    : undefined;

  // The canonical profile path for the demo HOME, so the backend publishes its control descriptor.
  const database = sharedProfilePaths(home).database;

  await mkdir(dirname(database), { recursive: true, mode: 0o700 });

  if (desktop) await writeFile(join(home, DEMO_MARKER), '');

  const defaults = defaultSettings();

  const demoWorkflow = fresh
    ? defaults.workflow
    : {
        ...defaults.workflow,
        stages: defaults.workflow.stages.map((stage) =>
          stage.id === 'publish' ? { ...stage, requiresApproval: true } : stage,
        ),
      };

  const profile = await prepareLocalProfile({
    database,
    freshOwner: { username: 'cjohnson', name: 'Chell Johnson' },
    device: {
      credential: join(root, 'device/key.json'),
      identity: async () => ({ uid: process.getuid?.() ?? 0, device: hashKey('visor demo') }),
    },
    initialSettings: {
      ...defaults,
      port: PORT,
      origin,
      provider: 'anthropic',
      model: DEMO_MODEL,
      // Intake watches the fixture Jira at its shortest poll, so one of Chell's tickets moved to In
      // Progress starts soon after. A fresh demo leaves it off, like a new install, and so does the
      // bench, whose idle measurement each poll would disturb.
      jiraEnabled: jira && !fresh,
      jiraIntervalMs: 15_000,
      jiraBoard: DEMO_JIRA_BOARD,
      workflowDefaultMode: 'auto',
      workflow: demoWorkflow,
      ...stories.settings,
      ...(fresh
        ? {}
        : {
            jiraProjects: Object.fromEntries(
              DEMO_JIRA_BOARD.projectKeys.map((key) => [key, [repository]]),
            ),
          }),
      chromeEndpoint: chrome?.endpoint,
      ...(fresh ? { setupComplete: false } : {}),
    },
  });

  // The demo has throwaway data on loopback, and the request checks still reject other hosts and
  // origins, so every request is the owner's and there is no sign-in.
  const session = profile.auth.session;

  profile.auth.session = async (headers, signal) =>
    (await session(headers, signal)) ?? {
      owner: profile.auth.owner,
      sessionId: 'demo',
      authSource: 'trusted-local',
    };

  if (sealed) profile.settings = sealedSettings(profile.settings);

  if (options.devServers) {
    const { startDemoDevServers } = await import('./demo/dev-servers');

    const machine = await startDemoDevServers(home, profile.settings.appearance, () =>
      board?.deliverCake(),
    );

    fixtureServers.add(machine.socket);
    stops.push(() => machine[Symbol.asyncDispose]());
    console.log(`Visor demo's other Rex: ${machine.url}`);
  }

  const openedPulls = new Map<number, string>();
  const scenarios = demoScenarios(site.url.origin, { openTicket, needsStory, openedPulls });
  const demoHome = createDemoHome(startedAt);
  const demoGoogle = createDemoGoogle(startedAt);
  const demoBeszel = createDemoBeszel({ busy: longLists });
  const longListRows = longLists ? LONG_LIST_ROWS : 0;
  const demoJira = createDemoJira(longListRows, stories.cards);
  const respond = createDemoResponder(scenarios, repository, stories.replies);
  const models = () => createDemoModels(respond, tokensPerSecond, stories.models);

  const playCommand = stories.play(() => app);

  const madeVms: Vm[] = [];

  const sealing: Partial<ReturnType<typeof sealedOverrides>> = sealed
    ? sealedOverrides({
        root,
        home,
        database,
        playedWorktree: playedTerminal ? () => board?.worktree() : undefined,
        playCommand,
        madeVms,
      })
    : { chatShell: playedChatShell(playCommand) };

  const vmVisors = vmChat
    ? createDemoVmVisors({
        root,
        home,
        origin,
        models,
        vms: async () => (await sealing.vms?.list()) ?? [],
        madeVms,
      })
    : undefined;

  if (vmVisors) stops.push(vmVisors.close);

  const { app } = await runtime.getRuntime({
    profile,
    overrides: {
      modelOptions: models(),
      desk: async () => AWAY,
      managedCli: () => demoManagedCli(board?.prepared, madeVms),
      extensions: openTicket ? [demoScreen] : undefined,
      cliCapabilities: demoCliCapabilities,
      cliInUse: demoCliInUse,
      repositoryProvider: demoRepositoryProvider,
      ciRun: demoCiRunner,
      integrationCommands: {
        gh: createDemoGh(longListRows, {
          patchOf: (pull) => (pull === OPEN_TICKET_PULL ? board?.patch() : undefined),
          needsStory,
          openedPulls,
        }),
        jiraRest: demoJira.rest,
        github: createDemoGithub({ ...DEMO_CI_JOBS, ...DEMO_GITHUB_JOBS }),
        deploy: demoDeploy,
      },
      gitAvatars: demoGitAvatars(),
      readJiraSite: async () => DEMO_JIRA_SITE,
      jiraReader: demoJira.reader,
      homeAssistantFetch: demoHome.fetch,
      googleFetch: demoGoogle.fetch,
      beszelFetch: demoBeszel.fetch,
      gws: demoGoogle.gws,
      devices: createDemoDevices(),
      devServers: async () => sites.servers,
      trash: async (paths) => {
        await mkdir(join(root, 'trash'), { recursive: true });

        for (const path of paths) {
          await rename(path, join(root, 'trash', `${crypto.randomUUID()}-${basename(path)}`));
        }
      },
      mdnsTools: demoMdnsTools,
      ...(linked
        ? {
            secrets: demoLinkedSecrets(createSecretRows(profile.store), stories.machines),
            linkFetch: answerAsMachines(origin, { work, reports: stories.reports }),
          }
        : {}),
      setup: createDemoSetup(site.url.origin, fresh),
      vmVisors: vmVisors?.visors,
      ...sealing,
    },
  });

  const prepareServer = async () => {
    if (!options.production) {
      const [{ createServer }, { default: developmentConfig }] = await Promise.all([
        import('vite'),
        import('../vite.config'),
      ]);

      const server = await createServer({
        ...(await developmentConfig({ command: 'serve', mode: 'development' })),
        configFile: false,
      });

      return () => server.listen();
    }

    const build = resolve(options.production);

    const [{ DesktopServerEntrySchema, listenerOptions }, { FRAME_PAGE_ROOT }] = await Promise.all([
      import('./server/local-backend/application'),
      import('./server/frame/page-root'),
    ]);

    // oxlint-disable-next-line visor/comments -- built server bundle stores runtime state on globalThis
    // The built server keeps its runtime state on globalThis, so it serves this process's runtime.
    const entry = DesktopServerEntrySchema.parse(await import(join(build, DESKTOP_RUNTIME.ssr)));

    return () => {
      const server = Bun.serve(
        listenerOptions({
          entry,
          state: { accepting: true, listener: undefined, pendingClaim: undefined },
          config: profile.configuration,
          clientRoot: join(build, DESKTOP_RUNTIME.client),
          frameRoot: FRAME_PAGE_ROOT,
        }),
      );

      runtime.onRuntimeClose(() => server.stop(true));

      return server;
    };
  };

  const listen = await prepareServer();

  await runtime.bindRuntimeListener(() => {
    reserved?.stop(true);

    return listen();
  });

  const setDefaultMode = async (mode: 'manual' | 'auto') => {
    const current = await profile.settings.read();

    await profile.settings.update({
      revision: current.revision,
      settings: { ...current.settings, workflowDefaultMode: mode },
    });
  };

  if (desktop) {
    console.log(
      `Waiting for the desktop app. Launch it with: open --env HOME=${home} "<path to ${WEB_MAC_APP}>"`,
    );

    while (!(await app.dashboard()).capabilities.chrome) await Bun.sleep(500);
  }

  const seedCrons = async () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    const briefing = await app.crons.createCron({
      name: 'Morning briefing',
      prompt: [
        'Summarize what changed in test-chambers yesterday and what needs me today.',
        '',
        '## Sections',
        '',
        '- **Overnight**: alerts and anything on the incident channel',
        '- **Today**: meetings and pull requests waiting on me',
        '- **Release**: what is still open for Test Chambers 4.12',
        '',
        '## Rules',
        '',
        '1. Keep it short enough to read on a phone.',
        '2. Skip any section with nothing new.',
        '3. End with the one thing that matters most today.',
      ].join('\n'),
      schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['07:00'] },
      timeZone,
      enabled: true,
    });

    await app.crons.runCron(briefing.id);
    await app.crons.createCron({
      name: 'Triage new error reports',
      prompt:
        'Group the error reports since the last run by cause and flag anything that touches checkout or the neurotoxin alarms.',
      schedule: { kind: 'interval', every: 1, unit: 'hours' },
      timeZone,
      enabled: true,
    });
    await app.crons.createCron({
      name: 'Cake delivery check',
      prompt:
        'Check whether the cake for chamber 09 has shipped. If it has not, say so plainly and move on.',
      schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['15:00'] },
      timeZone,
      enabled: true,
    });
    await app.crons.createCron({
      name: 'Weekend dependency review',
      prompt:
        'Review open dependency update pull requests and list the ones that are safe to merge.',
      schedule: { kind: 'weekly', days: [6], times: ['09:00', '13:00', '17:00'] },
      timeZone,
      project: repository,
      enabled: false,
    });
  };

  const seedChats = async () => {
    await app.chats.createChat(
      parseNewChat(
        needsStory
          ? { content: 'Watch the cake for chamber 09.', folder: repository, mode: 'folder' }
          : { content: 'Draft a short changelog entry for this week.', mode: 'folder' },
      ),
    );
    await app.chats.createChat(
      parseNewChat({
        content: 'List the turret voice lines we still need to record.',
        folder: turrets,
        mode: 'folder',
      }),
    );
    await app.chats.createChat(
      parseNewChat({
        content: 'People land back on /login after signing in. Can you fix it? It is TEST-428.',
        folder: repository,
        mode: 'folder',
      }),
    );
    // It links the ticket partway through its turn, which stamps it, so it ends before the next.
    await demoIdle(app);
    await app.chats.createChat(
      parseNewChat({
        content: 'Look over the chamber board and take your time.',
        folder: repository,
        mode: 'folder',
      }),
    );
  };

  const shareMockupLater = async () => {
    await demoUntil(
      app,
      async () => (await app.conversations.snapshot('TEST-436')).ticket.status === 'approval',
      { ms: 60_000, message: "TEST-436 didn't reach its approval within a minute." },
    );
    await shareChamberMockup(app.conversations);
  };

  const NOTHING_DUE_MS = 2 * 24 * 60 * 60_000;
  const boardRuns = stories.runs(OPEN_TICKET);

  let mockupShared = Promise.resolve();

  // Needs you lists the longest waiting first, so each ticket finishes its scripted work before the
  // next starts, and every run stamps them in the same order.
  const seedTickets = async () => {
    for (const mode of ['manual', 'auto'] as const) {
      await setDefaultMode(mode);

      for (const { key, summary, description } of scenarios.filter(
        (item) => item.mode === mode && stories.runs(item.key),
      )) {
        await app.jira.createTicket({
          key,
          summary: stories.cards.find(([card]) => card === key)?.[1] ?? summary,
          description,
        });
        await demoIdle(app);
      }
    }

    await app.conversations.approve('TEST-429');
    await demoIdle(app);
  };

  const seedDemo = async () => {
    await app.projects.addProjects({ paths: [repository, ...sideProjects] });

    await seedTickets();

    await setDefaultMode('auto');
    await seedChats();
    await stories.seed(app);

    if (longLists) await seedLongLists(app);

    if (longChat) await seedLongChat(app);

    if (heavyChat) await seedHeavyChat(app, repository);

    if (shapedChats) await seedShapedChats(app, repository);

    if (terminalColors) await seedTerminalColorsChat(app);

    if (realChat) await seedRealChat(app, repository, realChat);

    await seedUsageHistory(app);

    await app.memory.save({
      soul: 'You are Visor, a calm and precise assistant with a dry sense of humor. Keep answers short, say what you did, and ask before anything you cannot undo.',
      user: [
        'Chell is a senior engineer on the Test Chambers team at Aperture Laboratories.',
        'Likes short replies with the answer first.',
        'Reviews pull requests after lunch.',
      ].join('\n\n'),
      memory: [
        'test-chambers runs its checks with bun test.',
        'Dependency updates are reviewed on Saturdays.',
      ].join('\n\n'),
    });

    await seedCrons();
    await seedPlanning(
      app,
      repository,
      needsStory ? startedAt + NOTHING_DUE_MS : startedAt,
      boardRuns ? undefined : [],
    );

    if (!sidebarStory) await seedSnoozed(app, startedAt);

    await demoHome.seed(app, stories.settings.eventReminder);
    await demoGoogle.seed(app);
    await demoBeszel.seed(app);

    if (boardRuns) mockupShared = shareMockupLater();
  };

  if (!fresh) await seedDemo();

  console.log(demoBanner(origin));
  console.log(
    `Demo site: ${site.url.origin}${chrome ? `, Chrome debugging: ${chrome.endpoint}` : ''}`,
  );
  console.log('Ctrl-C stops the demo and deletes its data.');

  void mockupShared
    .then(() => demoIdle(app))
    .then(() => stories.settle(app))
    .then(() => ageDemoWorktrees(repository, startedAt))
    .then(
      () => console.log(DEMO_IDLE),
      async (error: unknown) => {
        console.error(error instanceof Error ? error.message : String(error));
        await cleanup();
        process.exit(1);
      },
    );

  if (open && !desktop) {
    Bun.spawn(['/usr/bin/open', origin], { stdout: 'ignore', stderr: 'ignore' });
  }
} catch (error) {
  await cleanup();
  throw error;
}
