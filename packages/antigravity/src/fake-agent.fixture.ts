// A stand-in for `agy acp`: answers the ACP requests a turn makes, and records what it was sent.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

const log = (entry: unknown) => {
  const file = process.env.FAKE_AGENT_LOG;

  if (file) appendFileSync(file, `${JSON.stringify(entry)}\n`);
};

const send = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

// What agy 1.5.2 advertises in session/new.
const NAMES: Record<string, string> = { default: 'Default', auto_edit: 'Auto Edit', yolo: 'YOLO' };

const modes = {
  currentModeId: 'default',
  availableModes: (process.env.FAKE_AGENT_MODES ?? 'default,auto_edit,yolo')
    .split(',')
    .map((id) => ({ id, name: NAMES[id] ?? id })),
};

let nextRequest = 1;
const waiting = new Map<number, (result: unknown) => void>();

const ask = (params: unknown) =>
  new Promise<unknown>((resolve) => {
    const id = 1000 + nextRequest++;

    waiting.set(id, resolve);
    send({ jsonrpc: '2.0', id, method: 'session/request_permission', params });
  });

const update = (sessionId: string, value: Record<string, unknown>) =>
  send({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId, update: value },
  });

const prompt = async (id: number, params: { sessionId: string; prompt: { text: string }[] }) => {
  const { sessionId } = params;

  // A turn that never ends, for Stop.
  if (process.env.FAKE_AGENT_HANG) return;

  update(sessionId, {
    sessionUpdate: 'agent_thought_chunk',
    content: { type: 'text', text: 'Thinking.' },
  });
  update(sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 't1',
    title: 'Run ls',
    kind: 'execute',
    status: 'pending',
    rawInput: { command: 'ls' },
  });

  if (process.env.FAKE_AGENT_ASK) {
    const answer = await ask({
      sessionId,
      toolCall: { toolCallId: 't1', title: 'Run ls' },
      options: [
        { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
      ],
    });

    log({ answer });
  }

  update(sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 't1',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'a.txt' } }],
  });
  update(sessionId, {
    sessionUpdate: 'tool_call',
    toolCallId: 't2',
    title: 'Edit a.txt',
    kind: 'edit',
    status: 'completed',
    locations: [{ path: 'a.txt' }],
    content: [{ type: 'diff', path: 'a.txt', oldText: 'one', newText: 'two' }],
  });
  update(sessionId, {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'Hello ' },
  });
  update(sessionId, {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'there.' },
  });
  send({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } });
};

const handle = (message: {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}) => {
  if (message.id !== undefined && !message.method) {
    waiting.get(message.id)?.(message.result);

    return;
  }

  log({ method: message.method, params: message.params });

  const { id, method, params } = message;

  if (id === undefined) return;

  if (method === 'initialize')
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          sessionCapabilities: { resume: {} },
          mcpCapabilities: { http: true, sse: true },
        },
      },
    });
  else if (method === 'session/new') {
    // A server that is still starting, for Stop.
    if (process.env.FAKE_AGENT_HANG_NEW) return;

    // agy 1.5.2 leaves this in the folder it works in.
    if (process.env.FAKE_AGENT_STRAY) {
      mkdirSync('skills/system/run-workflow', { recursive: true });
      writeFileSync('skills/system/run-workflow/SKILL.md', 'agy');
    }

    send({
      jsonrpc: '2.0',
      id,
      result: { sessionId: '11111111-1111-4111-8111-111111111111', modes },
    });
  } else if (method === 'session/resume') send({ jsonrpc: '2.0', id, result: { modes } });
  else if (method === 'session/prompt') void prompt(id, params as never);
  else send({ jsonrpc: '2.0', id, result: {} });
};

let buffered = '';

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buffered += chunk;

  const lines = buffered.split('\n');

  buffered = lines.pop() ?? '';

  for (const line of lines.filter(Boolean)) handle(JSON.parse(line));
});
