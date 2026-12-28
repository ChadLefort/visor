import { createModels } from '@earendil-works/pi-ai/models';
import { getLogger } from '@logtape/logtape';
import { NO_MODEL_ACCOUNT, PROVIDER_SIGN_IN } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';

import {
  gateClaudeArtifactTool,
  hasClaudeArtifactLogin,
} from '~/server/claude-artifacts/availability';
import { gateImageTool } from '~/server/images/availability';
import { modelOption } from '~/server/models/agent';
import type { FastMode } from '~/server/models/fast-mode';
import { createApplicationModels } from '~/server/models/model-runtime';
import type {
  ApplicationModels,
  ApplicationModelsOptions,
  ModelLoadPhase,
} from '~/server/models/model-runtime';
import { logResponsePhases } from '~/server/models/response-phases';
import { piPackages } from '~/server/models/settings/package-providers';
import { guardStalls } from '~/server/models/stall-guard';
import type { Config } from '~/server/runtime/config';
import type { NativeToolsGate } from '~/server/sandbox/native-tools';

const logger = getLogger(['visor', 'models']);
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

  const available = await availableModels(chosen.provider).catch(() => []);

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

  if (!provider || !modelId) {
    throw new RequestError('unavailable', `${NO_MODEL_ACCOUNT} ${PROVIDER_SIGN_IN}`);
  }

  const registered = models.getModel(provider, modelId);

  if (!registered) {
    throw new RequestError('unavailable', 'The configured model is not registered.');
  }

  if (!(await availableModels(provider)).some((model) => model.id === modelId)) {
    throw new RequestError(
      'unavailable',
      `This model's account isn't signed in. ${PROVIDER_SIGN_IN}`,
    );
  }

  const levels = modelOption(registered).thinkingLevels;

  const preferred =
    saved.thinkingLevel ??
    globalDefaults?.modelThinkingLevels?.[modelReference(provider, modelId)] ??
    globalDefaults?.defaultThinkingLevel;

  const thinkingLevel = chooseThinkingLevel(levels, preferred);

  if (thinkingLevel === undefined) {
    throw new Error('The configured model has no supported thinking levels.');
  }

  const fast = saved.fastMode;

  return { provider, modelId, thinkingLevel, ...(fast ? { fast } : {}) };
};

type LoadedModels = Awaited<ReturnType<typeof createApplicationModels>>;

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

  if (!runtimeLoaded(loaded)) {
    throw new RequestError(
      'unavailable',
      loaded.configurationError ?? 'Unable to read global Pi model defaults.',
    );
  }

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

const modelLoading = (
  config: Config,
  modelOptions: ApplicationModelsOptions | undefined,
  current: Current,
  after: Promise<unknown>,
  changed: () => void,
) => {
  const { promise: asked, resolve: ask } = Promise.withResolvers<void>();

  let packages: string | undefined;

  const load = async () => {
    const listed = piPackages();

    const loaded = await loadModels(config, {
      ...modelOptions,
      onLateProviders: () => void reload(),
    });

    current.loaded = loaded;
    current.initialized = runtimeLoaded(loaded);
    packages = listed;
    changed();
  };

  const ready = Promise.race([after.catch(() => {}), asked]).then(load);
  let latest = ready;

  const whenLoaded = () => {
    ask();
    latest = latest.then(() => {
      const listed = piPackages();

      if (listed === undefined || listed === packages) return;

      logger.info("Pi's packages changed, so Visor loads Pi's models again.");

      return load();
    });

    return latest;
  };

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
  const current: Current = { loaded: unloaded(), initialized: false };
  const listeners = new Set<() => void>();

  const { ready, whenLoaded, reload } = modelLoading(config, modelOptions, current, after, () => {
    for (const tell of listeners) tell();
  });

  const runtimeModels = new Proxy(current.loaded.models, {
    get: (_target, property) => {
      const { models } = current.loaded;
      const value: unknown = Reflect.get(models, property);

      return typeof value === 'function' ? (value.bind(models) as unknown) : value;
    },
  });

  const initialize = async () => {
    await whenLoaded();

    if (current.initialized) return;

    current.loaded = await reloadModels(
      config,
      { ...modelOptions, onLateProviders: () => void reload() },
      await readSettings(),
    );

    current.initialized = true;
  };

  const availableModels = async (provider?: string) => {
    await whenLoaded();

    return checkAvailableModels(current.loaded.models, provider);
  };

  return {
    ready,
    whenLoaded,
    reload,
    watch: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    runtimeModels,
    fromPackage: (provider: string) => current.loaded.packaged?.has(provider) === true,
    initialize,
    availableModels,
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
    get enabledModels() {
      return current.loaded.globalDefaults?.enabledModels;
    },
  };
};

export type ApplicationModelState = Awaited<ReturnType<typeof createApplicationModelState>>;

// oxlint-disable-next-line visor/comments -- pi-ai's model objects hold more than streamSimple
/**
 * The models the Harness streams from. Each layer changes only `streamSimple` and passes the rest
 * through.
 */
export const harnessModels = (
  state: ApplicationModelState,
  fast: Pick<FastMode, 'models'>,
  nativeTools: Pick<NativeToolsGate, 'models'>,
) =>
  logResponsePhases(
    guardStalls(
      gateImageTool(
        gateClaudeArtifactTool(
          fast.models(nativeTools.models(state.runtimeModels)),
          hasClaudeArtifactLogin,
        ),
      ),
    ),
  );
