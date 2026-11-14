import type {
  AssistantMessageEvent,
  AssistantMessageEventStream,
  Models,
} from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'models', 'response']);

/** How one model response went: when each phase began and how its text arrived, numbers only. */
export type ResponsePhases = {
  outcome: string;
  /** From the request until anything came back. */
  waitingMs: number;
  /** From the first thinking until the first text or tool call, or the end. */
  thinkingMs: number;
  /** From the request until the first text. */
  firstTextMs?: number;
  /** From the first text to the last. */
  textMs: number;
  textDeltas: number;
  largestDeltaChars: number;
  totalMs: number;
};

const logPhases = (phases: ResponsePhases) =>
  logger.debug(
    'Model response {outcome}: waited {waitingMs} ms, thought {thinkingMs} ms, first text at {firstTextMs} ms, {textDeltas} text deltas over {textMs} ms, largest {largestDeltaChars} chars, {totalMs} ms in all.',
    { ...phases, firstTextMs: phases.firstTextMs ?? 'none' },
  );

const round = (ms: number) => Math.round(ms);

/** Follows one response's events and reports its phases once, when it ends. */
const followPhases = (start: number, report: (phases: ResponsePhases) => void) => {
  let thinking: number | undefined;
  let answering: number | undefined;
  let firstText: number | undefined;
  let lastText: number | undefined;
  let textDeltas = 0;
  let largestDeltaChars = 0;
  let ended = false;

  const end = (outcome: string, at: number) => {
    if (ended) return;

    ended = true;

    const replied = answering ?? at;

    report({
      outcome,
      waitingMs: round((thinking ?? replied) - start),
      thinkingMs: thinking === undefined ? 0 : round(replied - thinking),
      ...(firstText === undefined ? {} : { firstTextMs: round(firstText - start) }),
      textMs: round((lastText ?? firstText ?? at) - (firstText ?? at)),
      textDeltas,
      largestDeltaChars,
      totalMs: round(at - start),
    });
  };

  const see = (event: AssistantMessageEvent, at: number) => {
    switch (event.type) {
      case 'thinking_start':
      case 'thinking_delta':
        thinking ??= at;
        break;
      case 'text_delta':
        answering ??= at;
        firstText ??= at;
        lastText = at;
        textDeltas++;
        largestDeltaChars = Math.max(largestDeltaChars, event.delta.length);
        break;
      case 'toolcall_start':
        answering ??= at;
        break;
      case 'done':
        end(event.reason, at);
        break;
      case 'error':
        end(event.reason, at);
        break;
      default:
        break;
    }
  };

  return { see, end };
};

type PhaseClock = { now: () => number; report: (phases: ResponsePhases) => void };

// Pi Durable reads the stream once, in a `for await`, so its iterator is where the events pass.
const observe = (stream: AssistantMessageEventStream, { now, report }: PhaseClock) => {
  const phases = followPhases(now(), report);
  const iterate = stream[Symbol.asyncIterator].bind(stream);

  stream[Symbol.asyncIterator] = () => {
    const iterator = iterate();

    return {
      next: async () => {
        const result = await iterator.next();

        if (result.done) phases.end('ended', now());
        else phases.see(result.value, now());

        return result;
      },
      return: async (value?: unknown) => {
        phases.end('stopped', now());

        return iterator.return ? iterator.return(value) : { done: true, value };
      },
    };
  };

  return stream;
};

/**
 * Logs each model response's phases at debug level: how long it waited for the model, how long the
 * model thought, and how its text arrived. Only numbers, never what it said.
 */
export const logResponsePhases = (
  models: Models,
  clock: PhaseClock = { now: () => performance.now(), report: logPhases },
): Models =>
  new Proxy(models, {
    get: (target, property) =>
      property === 'streamSimple'
        ? (((model, request, options) =>
            observe(
              target.streamSimple(model, request, options),
              clock,
            )) satisfies Models['streamSimple'])
        : Reflect.get(target, property),
  });
