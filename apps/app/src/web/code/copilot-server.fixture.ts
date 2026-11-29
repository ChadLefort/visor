// A stand-in for Copilot's language server, run as its own process the way the real one is: it
// only starts as Visor, and suggests a call after whatever's typed on the line.
type Message = {
  id?: number;
  method?: string;
  params?: {
    initializationOptions?: { editorInfo?: { name?: string } };
    textDocument?: { uri: string; text?: string };
    contentChanges?: { text: string }[];
    position?: { line: number; character: number };
  };
};

const SUGGESTED = 'Suggested(1, 2)';
const docs = new Map<string, string>();
let pending = '';

const send = (message: object) => {
  const body = JSON.stringify({ jsonrpc: '2.0', ...message });

  process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
};

const suggest = ({ id, params }: Message) => {
  const { textDocument, position } = params ?? {};
  const line = (docs.get(textDocument?.uri ?? '') ?? '').split('\n')[position?.line ?? 0] ?? '';
  const typed = line.slice(0, position?.character ?? 0);

  send({
    id,
    result: {
      items: [
        {
          insertText: `${typed}${SUGGESTED}`,
          range: { start: { line: position?.line ?? 0, character: 0 }, end: position },
          command: {
            title: 'Completion accepted',
            command: 'github.copilot.didAcceptCompletionItem',
            arguments: ['suggestion-1'],
          },
        },
      ],
    },
  });
};

const handle = (message: Message) => {
  const { id, method, params } = message;

  if (method === 'initialize') {
    if (params?.initializationOptions?.editorInfo?.name === 'Visor') {
      send({ id, result: { capabilities: { textDocumentSync: 1, inlineCompletionProvider: {} } } });
    } else send({ id, error: { code: -32_602, message: 'editorInfo is required' } });

    return;
  }

  if (method === 'textDocument/didOpen' || method === 'textDocument/didChange') {
    const text = params?.textDocument?.text ?? params?.contentChanges?.at(-1)?.text ?? '';

    docs.set(params?.textDocument?.uri ?? '', text);

    return;
  }

  if (method === 'textDocument/inlineCompletion') suggest(message);
  else if (id !== undefined) send({ id, result: null });
};

process.stdin.on('data', (chunk: Buffer) => {
  pending += chunk.toString();

  for (;;) {
    const header = /Content-Length: (\d+)\r\n\r\n/.exec(pending);

    if (!header) return;

    const start = header.index + header[0].length;
    const end = start + Number(header[1]);

    if (pending.length < end) return;

    handle(JSON.parse(pending.slice(start, end)) as Message);
    pending = pending.slice(end);
  }
});
