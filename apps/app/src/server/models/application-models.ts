import { createModels } from '@earendil-works/pi-ai/models';
import { getLogger } from '@logtape/logtape';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import { type AgentSettings, modelReference } from '@visor/shared/types';

import { gateImageTool } from '~/server/images/availability';
import { modelOption } from '~/server/models/agent';
import { type FastMode } from '~/server/models/fast-mode';
import {
  type ApplicationModels,
  type ApplicationModelsOptions,
  createApplicationModels,
  type ModelLoadPhase,
} from '~/server/models/model-runtime';
import { logResponsePhases } from '~/server/models/response-phases';
import { piPackages } from '~/server/models/settings/package-providers';
import { guardStalls } from '~/server/models/stall-guard';
import type { Config } from '~/server/runtime/config';
import type { NativeToolsGate } from '~/server/sandbox/native-tools';

const logger = getLogger(['visor', 'models']);
// Beside the backend's startup line, which has the same category.
const timingLogger = getLogger(['visor', 'runtime']);

const defaultModel = ({ globalDefaults }: ApplicationModels, saved: SettingsValues) => {
  const provider = saved.provider ?? globalDefaults?.defaultProvider;

  const modelId =
    saved.model ??
    (provider === globalDefaults?.defaultProvider ? globalDefaults?.defaultModel : undefined);

  return { provider, modelId };
};

type AvailableModels = (
  provider?: string,
) => ReturnType<ApplicationModels['models']['getAvailable']>;

// The default model, or with none in Settings or Pi, the first one a picker offers that has a
// working login, as Pi itself starts without a default. Claude Code's extension lists its
// recommended model first, so a subscription set up without a default starts on that.
const startingModel = async (
  loaded: ApplicationModels,
  saved: SettingsValues,
  availableModels: AvailableModels,
) => {
  const chosen = defaultModel(loaded, saved);

  if (chosen.provider && chosen.modelId) return chosen;

  const available = await availableModels(chosen.provider).catch(
    () => /* Logins that can't be checked offer no model, so the caller asks for one. */ [],
  );

  const [first] = available;

  return first ? { provider: first.provider, modelId: first.id } : chosen;
};

const resolveInitialAgentSettings = async (
  loaded: ApplicationModels,
  saved: SettingsValues,
  availableModels: AvailableModels,
): Promise<AgentSettings> => {
  const { models, globalDefaults } = loaded;
  const { provider, modelId } = await startingModel(loaded, saved, availableModels);

  if (!provider || !modelId)
    throw new WorkflowControlError(
      'unavailable',
      'Configure an available live Pi model before starting a task.',
    );

  const registered = models.getModel(provider, modelId);

  if (!registered)
    throw new WorkflowControlError('unavailable', 'The configured model is not registered.');

  if (!(await availableModels(provider)).some((model) => model.id === modelId))
    throw new WorkflowControlError(
      'unavailable',
      'The configured model is unavailable. Configure its credentials in Pi.',
    );

  const levels = modelOption(registered).thinkingLevels;

  const preferred =
    saved.thinkingLevel ??
    globalDefaults?.modelThinkingLevels?.[modelReference(provider, modelId)] ??
    globalDefaults?.defaultThinkingLevel;

  const thinkingLevel = chooseThinkingLevel(levels, preferred);

  if (thinkingLevel === undefined)
    throw new Error('The configured model has no supported thinking levels.');

  const fast = saved.fastMode;

  return { provider, modelId, thinkingLevel, ...(fast ? { fast } : {}) };
};

type LoadedModels = Awaited<ReturnType<typeof createApplicationModels>>;

// Pi's runtime and defaults loaded, though the default model may be gone. Starting work checks
// that model again, so the pickers still offer every other model with a working login.
const runtimeLoaded = (loaded: LoadedModels) => Boolean(loaded.globalDefaults);

const reloadModels = async (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  saved: SettingsValues,
) => {
  const loaded = await createApplicationModels(
    { ...config, provider: saved.provider, model: saved.model, thinkingLevel: saved.thinkingLevel },
    modelOptions,
  );

  if (!runtimeLoaded(loaded))
    throw new WorkflowControlError(
      'unavailable',
      loaded.configurationError ?? 'Unable to read global Pi model defaults.',
    );

  return loaded;
};

const checkAvailableModels = async (models: LoadedModels['models'], provider?: string) => {
  try {
    return await models.getAvailable(provider);
  } catch (error) {
    throw new Error(
      'Model availability could not be checked. Check the configured provider credentials.',
      { cause: error },
    );
  }
};

const unloaded = (): LoadedModels => ({ models: createModels() });

const phaseList = (phases: Map<ModelLoadPhase, number>) =>
  [...phases].map(([phase, ms]) => `${phase} ${Math.round(ms)} ms`).join(', ');

/**
 * Pi's models as the backend starts, and how long each part took, in the backend's log beside its
 * startup line: they load after the backend listens, so the line says when they were ready too.
 */
const loadModels = async (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
): Promise<LoadedModels> => {
  const phases = new Map<ModelLoadPhase, number>();
  const started = performance.now();

  const time = async <T>(phase: ModelLoadPhase, run: () => Promise<T> | T) => {
    const at = performance.now();

    try {
      return await run();
    } finally {
      phases.set(phase, (phases.get(phase) ?? 0) + performance.now() - at);
    }
  };

  try {
    return await createApplicationModels(config, modelOptions, time);
  } catch (error) {
    logger.warn("Pi's models couldn't load: {error}", { error });

    return {
      ...unloaded(),
      configurationError:
        'Unable to initialize the Pi model runtime. Check your local Pi provider configuration.',
    };
  } finally {
    timingLogger.info(
      "Visor loaded Pi's models in {total} ms, ready {at} ms after it started: {phases}",
      {
        total: Math.round(performance.now() - started),
        at: Math.round(performance.now()),
        phases: phaseList(phases),
      },
    );
  }
};

type Current = { loaded: LoadedModels; initialized: boolean };

/**
 * Loads Pi's models into `current` once `after` settles or a reader asks, and again whenever a
 * reader asks after `pi install` has changed Pi's packages.
 */
const modelLoading = (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  current: Current,
  after: Promise<unknown>,
) => {
  const { promise: asked, resolve: ask } = Promise.withResolvers<void>();

  // A runtime brought in whole loads no Pi packages, so there are none to follow.
  const readPackages =
    modelOptions?.readPiPackages ?? (modelOptions?.createRuntime ? () => undefined : piPackages);

  let packages: string | undefined;

  const load = async () => {
    const listed = readPackages();
    const loaded = await loadModels(config, modelOptions);

    current.loaded = loaded;
    current.initialized = runtimeLoaded(loaded);
    packages = listed;
  };

  const ready = Promise.race([after.catch(() => {}), asked]).then(load);
  let latest = ready;

  // Asks for them now, for a reader that can't wait for the window.
  const whenLoaded = () => {
    ask();
    latest = latest.then(() => {
      const listed = readPackages();

      if (listed === undefined || listed === packages) return;

      logger.info("Pi's packages changed, so Visor loads Pi's models again.");

      return load();
    });

    return latest;
  };

  // Loads them again after anything already loading, as a restart would.
  const reload = () => {
    latest = latest.then(load);

    return latest;
  };

  return { ready, whenLoaded, reload };
};

/**
 * Pi's models, which can take a second or more to load where Pi's packages add providers. They load
 * once `after` settles, the backend's control socket answering, so they never hold up the window,
 * or sooner if something asks for them first. Everything that reads them waits for `whenLoaded`,
 * and the synchronous getters are for code that already has.
 */
export const createApplicationModelState = (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  readSettings: () => Promise<SettingsValues>,
  after: Promise<unknown> = Promise.resolve(),
) => {
  // Replaced whole as Pi's models reload, so nothing from the last load lingers.
  const current: Current = { loaded: unloaded(), initialized: false };
  const { ready, whenLoaded, reload } = modelLoading(config, modelOptions, current, after);

  const runtimeModels = new Proxy(current.loaded.models, {
    get: (_target, property) => {
      const { models } = current.loaded;
      const value: unknown = Reflect.get(models, property);

      return typeof value === 'function' ? value.bind(models) : value;
    },
  });

  const initialize = async () => {
    await whenLoaded();

    if (current.initialized) return;

    current.loaded = await reloadModels(config, modelOptions, await readSettings());
    current.initialized = true;
  };

  const availableModels = async (provider?: string) => {
    await whenLoaded();

    return checkAvailableModels(current.loaded.models, provider);
  };

  return {
    /** Settles once Pi's models have loaded, whether or not they could, without asking for them. */
    ready,
    /** Asks for Pi's models now and settles once they have loaded. */
    whenLoaded,
    /** Loads Pi's models again, for sign-ins and settings setup just made. */
    reload,
    runtimeModels,
    initialize,
    availableModels,
    /**
     * The default model's provider and id, whether or not it can run, or without a default, the
     * model a new chat starts on.
     */
    defaultModel: async () => {
      await whenLoaded();

      const { provider, modelId } = await startingModel(
        current.loaded,
        await readSettings(),
        availableModels,
      );

      return provider && modelId ? { provider, modelId } : undefined;
    },
    initialAgentSettings: async (captured?: SettingsValues) => {
      await whenLoaded();

      return resolveInitialAgentSettings(
        current.loaded,
        captured ?? (await readSettings()),
        availableModels,
      );
    },
    get models() {
      return current.loaded.models;
    },
    get initialized() {
      return current.initialized;
    },
    /** Pi's own `enabledModels`, the pickers' starting choice until the owner makes one. */
    get enabledModels() {
      return current.loaded.globalDefaults?.enabledModels;
    },
  };
};

export type ApplicationModelState = Awaited<ReturnType<typeof createApplicationModelState>>;

/**
 * The models the Harness streams from. Each layer changes only `streamSimple` and passes the rest
 * through, from the outside in:
 *
 * 1. The phase log times each response from its request, around everything else.
 * 2. The stall guard ends a stream whose fetch goes quiet, around everything else the stream does.
 * 3. The image gate drops `generate_image` from a request while no image login exists.
 * 4. Fast mode asks for the fast tier on the payload of a fast conversation's request.
 * 5. The native tools gate turns a sandboxed conversation away from providers whose own tools run
 *    outside the sandbox.
 * 6. The runtime models, which follow Pi's models as they reload, so every layer sees the reload.
 */
export const harnessModels = (
  state: ApplicationModelState,
  fast: Pick<FastMode, 'models'>,
  nativeTools: Pick<NativeToolsGate, 'models'>,
) =>
  logResponsePhases(
    guardStalls(gateImageTool(fast.models(nativeTools.models(state.runtimeModels)))),
  );
