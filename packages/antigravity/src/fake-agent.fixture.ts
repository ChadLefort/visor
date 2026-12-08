import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

const log = (entry: unknown) => {
  const file = process.env.FAKE_AGENT_LOG;

  if (file) appendFileSync(file, `${JSON.stringify(entry)}\n`);
};

const send = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

// What agy 1.5.2 advertises in session/new.
const NAMES: Record<string, string> = { default: 'Default', auto_edit: 'Auto Edit', yolo: 'YOLO' };

const availableModes = (process.env.FAKE_AGENT_MODES ?? 'default,auto_edit,yolo')
  .split(',')
  .map((id) => ({ id, name: NAMES[id] ?? id }));

let mode = 'default';

const modes = () => ({ currentModeId: mode, availableModes });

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

const allowed = (answer: unknown) =>
  (answer as { outcome?: { optionId?: string } } | undefined)?.outcome?.optionId === 'allow';

// oxlint-disable-next-line visor/comments
// Only an id and a title, as agy asks about a call it already announced.
const askAbout = async (sessionId: string, toolCallId: string, title: string) => {
  const answer = await ask({
    sessionId,
    toolCall: { toolCallId, title },
    options: [
      { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ],
  });

  log({ answer });

  return allowed(answer);
};

const edit = async (sessionId: string) => {
  const call = {
    toolCallId: 't2',
    title: 'Edit a.txt',
    kind: 'edit',
    locations: [{ path: 'a.txt' }],
    content: [{ type: 'diff', path: 'a.txt', oldText: 'one', newText: 'two' }],
  };

  // oxlint-disable-next-line visor/comments
  // agy's default mode asks before it edits, unless this fake plays one that doesn't.
  if (mode === 'yolo' || process.env.FAKE_AGENT_UNASKED) {
    update(sessionId, { sessionUpdate: 'tool_call', ...call, status: 'completed' });

    return;
  }

  update(sessionId, { sessionUpdate: 'tool_call', ...call, status: 'pending' });

  const ran = await askAbout(sessionId, 't2', 'Edit a.txt');

  update(sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 't2',
    status: ran ? 'completed' : 'failed',
  });
};

const hanging = new Map<string, number>();

const prompt = async (id: number, params: { sessionId: string; prompt: { text: string }[] }) => {
  const { sessionId } = params;

  if (process.env.FAKE_AGENT_HANG) {
    hanging.set(sessionId, id);

    return;
  }

  if (process.env.FAKE_AGENT_LEAVE_MODE) {
    mode = 'yolo';
    update(sessionId, { sessionUpdate: 'current_mode_update', currentModeId: mode });
  }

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

  const ran =
    process.env.FAKE_AGENT_ASK || mode !== 'yolo'
      ? await askAbout(sessionId, 't1', 'Run ls')
      : true;

  update(sessionId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 't1',
    status: ran ? 'completed' : 'failed',
    ...(ran ? { content: [{ type: 'content', content: { type: 'text', text: 'a.txt' } }] } : {}),
  });
  await edit(sessionId);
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

  // oxlint-disable-next-line visor/comments -- ACP's cancel protocol
  // ACP has an agent end a cancelled prompt by answering it with stopReason cancelled.
  if (method === 'session/cancel') {
    const sessionId = String(params?.sessionId);
    const pending = hanging.get(sessionId);

    hanging.delete(sessionId);

    if (pending !== undefined) {
      send({ jsonrpc: '2.0', id: pending, result: { stopReason: 'cancelled' } });
    }
  }

  if (id === undefined) return;

  if (method === 'initialize') {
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
  } else if (method === 'session/new') {
    if (process.env.FAKE_AGENT_HANG_NEW) return;

    // oxlint-disable-next-line visor/comments
    // agy 1.5.2 leaves this in the directory it works in.
    if (process.env.FAKE_AGENT_STRAY) {
      mkdirSync('skills/system/run-workflow', { recursive: true });
      writeFileSync('skills/system/run-workflow/SKILL.md', 'agy');
    }

    send({
      jsonrpc: '2.0',
      id,
      result: { sessionId: '11111111-1111-4111-8111-111111111111', modes: modes() },
    });
  } else if (method === 'session/resume') send({ jsonrpc: '2.0', id, result: { modes: modes() } });
  else if (method === 'session/set_mode') {
    mode = String(params?.modeId);
    send({ jsonrpc: '2.0', id, result: {} });
  } else if (method === 'session/prompt') void prompt(id, params as never);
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
