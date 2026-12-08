import { LSPClient } from '@codemirror/lsp-client';
import type { LSPClientConfig, Transport } from '@codemirror/lsp-client';
import { LSP_REQUEST_TIMEOUT_MS, providerSettings } from '@visor/shared/code/lsp-providers';
import type { LspProvider } from '@visor/shared/code/lsp-providers';
import * as z from 'zod/mini';

import { pushDiagnostics } from './diagnostics';
import { sanitizeDocs } from './docs';
import { sharedFileWorkspace } from './workspace';

// CodeMirror's capability merge breaks arrays already present in its defaults.
const SESSION_CAPABILITIES = {
  textDocument: {
    documentSymbol: { hierarchicalDocumentSymbolSupport: true },
    documentHighlight: {},
    inlayHint: {},
    callHierarchy: {},
    selectionRange: {},
    rename: { prepareSupport: true },
    codeAction: {
      codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'source'] } },
    },
    completion: {
      completionItem: {
        snippetSupport: true,
        labelDetailsSupport: true,
        resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] },
      },
    },
  },
  workspace: {
    configuration: true,
    diagnostics: { refreshSupport: true },
    symbol: {},
    workspaceEdit: { documentChanges: true },
    fileOperations: { willRename: true },
  },
};

type LspFailureKind = 'unsupported' | 'cancelled' | 'other';

class LspFailure extends Error {
  constructor(
    readonly kind: LspFailureKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

type LspResult<T> = { ok: true; value: T } | { ok: false; error: LspFailure };

type RequestOptions = { timeout?: number };

type Pending = {
  params: unknown;
  sent: boolean;
  timer: ReturnType<typeof setTimeout>;
  reject: (error: LspFailure) => void;
  resolve: (value: unknown) => void;
};

type Capability = Exclude<keyof NonNullable<LSPClient['serverCapabilities']>, 'experimental'>;

const CAPABILITIES: Record<string, Capability> = {
  'textDocument/hover': 'hoverProvider',
  'textDocument/formatting': 'documentFormattingProvider',
  'textDocument/definition': 'definitionProvider',
  'textDocument/typeDefinition': 'typeDefinitionProvider',
  'textDocument/implementation': 'implementationProvider',
  'textDocument/references': 'referencesProvider',
  'textDocument/prepareRename': 'renameProvider',
  'textDocument/rename': 'renameProvider',
  'textDocument/codeAction': 'codeActionProvider',
  'textDocument/completion': 'completionProvider',
  'textDocument/signatureHelp': 'signatureHelpProvider',
  'textDocument/diagnostic': 'diagnosticProvider',
  'textDocument/documentSymbol': 'documentSymbolProvider',
  'textDocument/documentHighlight': 'documentHighlightProvider',
  'textDocument/inlayHint': 'inlayHintProvider',
  'textDocument/prepareCallHierarchy': 'callHierarchyProvider',
  'callHierarchy/incomingCalls': 'callHierarchyProvider',
  'callHierarchy/outgoingCalls': 'callHierarchyProvider',
  'textDocument/selectionRange': 'selectionRangeProvider',
  'workspace/symbol': 'workspaceSymbolProvider',
};

// RequestCancelled, ContentModified and ServerCancelled: the answer is stale, not wrong.
const CANCELLED_CODES = new Set([-32_800, -32_801, -32_802]);

export const RpcMessageSchema = z.looseObject({
  id: z.optional(z.union([z.number(), z.string()])),
  method: z.optional(z.string()),
  result: z.optional(z.unknown()),
  error: z.optional(z.unknown()),
  params: z.optional(z.unknown()),
});

const ConfigurationSchema = z.object({
  items: z.optional(z.array(z.object({ section: z.optional(z.string()) }))),
});

const DocumentSchema = z.object({ textDocument: z.object({ uri: z.string() }) });

const documentUri = (params: unknown) => DocumentSchema.safeParse(params).data?.textDocument.uri;

const failureOf = (error: unknown) =>
  error instanceof LspFailure
    ? error
    : new LspFailure(
        error &&
          typeof error === 'object' &&
          'code' in error &&
          CANCELLED_CODES.has(Number(error.code))
          ? 'cancelled'
          : 'other',
        error && typeof error === 'object' && 'message' in error
          ? String(error.message)
          : 'The language server request failed',
        { cause: error },
      );

export const requestResult = async <Params, Result>(
  client: Pick<SessionClient, 'request'>,
  method: string,
  params: Params,
  options?: RequestOptions,
): Promise<LspResult<Result>> => {
  try {
    const value = await client.request<Params, Result>(method, params, options);

    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: failureOf(error) };
  }
};

// CodeMirror 6.3 leaves pending requests and initialization alive on disconnect.
export class SessionClient extends LSPClient {
  private wire?: Transport;
  private libraryReceive?: (message: string) => void;
  private stopped = false;
  private nextId = 0;
  private rejectReady: (error: LspFailure) => void;
  private pending = new Map<string, Pending>();
  private deadlineMs: number;
  private readonly diagnosticRefresh = new Set<() => void>();

  constructor(
    config: LSPClientConfig,
    public provider: LspProvider = 'standard',
  ) {
    super({
      timeout: LSP_REQUEST_TIMEOUT_MS,
      sanitizeHTML: sanitizeDocs,
      workspace: sharedFileWorkspace,
      extensions: [{ clientCapabilities: SESSION_CAPABILITIES }, pushDiagnostics],
      ...config,
    });
    this.deadlineMs = config.timeout ?? LSP_REQUEST_TIMEOUT_MS;

    const initialized = this.initializing;
    const ready = Promise.withResolvers<null>();

    this.rejectReady = ready.reject;
    this.initializing = ready.promise;
    void initialized.then(ready.resolve, ready.reject);
    void this.initializing.catch(() => {});
  }

  override get connected() {
    return Boolean(this.wire) && !this.stopped;
  }

  private receive = (message: string) => {
    const read = RpcMessageSchema.safeParse(JSON.parse(message));

    if (!read.success) {
      this.libraryReceive?.(message);

      return;
    }

    const reply = read.data;

    if (
      reply.id !== undefined &&
      (reply.method === 'workspace/configuration' ||
        reply.method === 'client/registerCapability' ||
        reply.method === 'workspace/diagnostic/refresh')
    ) {
      this.wire?.send(
        JSON.stringify({
          jsonrpc: '2.0',
          id: reply.id,
          result:
            reply.method === 'workspace/configuration'
              ? providerSettings(
                  this.provider,
                  ConfigurationSchema.safeParse(reply.params).data?.items,
                )
              : null,
        }),
      );

      if (reply.method === 'workspace/diagnostic/refresh') this.refreshDiagnostics();

      return;
    }

    if (typeof reply.id === 'string' && reply.id.startsWith('pi-') && !reply.method) {
      this.settle(
        reply.id,
        reply.error
          ? { ok: false, error: failureOf(reply.error) }
          : { ok: true, value: reply.result },
      );

      return;
    }

    this.libraryReceive?.(message);
  };

  override connect(transport: Transport) {
    if (this.stopped || this.wire) {
      throw new LspFailure('other', 'This language server session cannot reconnect');
    }

    this.wire = transport;
    transport.subscribe(this.receive);
    super.connect({
      send: (message) => {
        if (!this.stopped) transport.send(message);
      },
      subscribe: (handler) => {
        this.libraryReceive = handler;
      },
      unsubscribe: () => {
        this.libraryReceive = undefined;
      },
    });

    return this;
  }

  private settle(id: string, result: LspResult<unknown>) {
    const request = this.pending.get(id);

    if (!request) return;

    this.pending.delete(id);
    clearTimeout(request.timer);

    if (result.ok) request.resolve(result.value);
    else request.reject(result.error);
  }

  override request<Params, Result>(
    method: string,
    params: Params,
    options: RequestOptions = {},
  ): Promise<Result> {
    if (this.stopped) return Promise.reject(new LspFailure('other', 'The language server stopped'));

    const id = `pi-${++this.nextId}`;
    const reply = Promise.withResolvers<Result>();

    const timer = setTimeout(
      () => this.cancel(id, new LspFailure('other', 'The language server request timed out')),
      options.timeout ?? this.deadlineMs,
    );

    this.pending.set(id, {
      params,
      sent: false,
      timer,
      reject: reply.reject,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- LSPClient.request lets the caller name the reply's type, as the library's own requests do
      resolve: (value) => reply.resolve(value as Result),
    });
    void this.initializing.then(
      () => {
        const request = this.pending.get(id);

        if (!request) return;

        const capability = CAPABILITIES[method];
        const capabilities = this.serverCapabilities;

        const supported =
          method === 'completionItem/resolve'
            ? capabilities?.completionProvider?.resolveProvider
            : method === 'workspace/willRenameFiles'
              ? capabilities?.workspace?.fileOperations?.willRename
              : !capability || capabilities?.[capability];

        try {
          if (!supported) {
            throw new LspFailure('unsupported', 'The language server does not support this action');
          }

          request.sent = true;
          this.wire?.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
        } catch (error) {
          this.settle(id, { ok: false, error: failureOf(error) });
        }
      },
      (error: unknown) => this.settle(id, { ok: false, error: failureOf(error) }),
    );

    return reply.promise;
  }

  private cancel(id: string, error: LspFailure) {
    const request = this.pending.get(id);

    if (!request) return;

    this.settle(id, { ok: false, error });

    if (request.sent && !this.stopped) {
      try {
        this.wire?.send(
          JSON.stringify({ jsonrpc: '2.0', method: '$/cancelRequest', params: { id } }),
        );
      } catch {
        this.disconnect();
      }
    }
  }

  override notification(method: string, params: unknown) {
    if (this.stopped) return;

    if (method === 'textDocument/didClose') {
      const uri = documentUri(params);

      for (const [id, request] of this.pending) {
        if (uri !== undefined && documentUri(request.params) === uri) {
          this.cancel(id, new LspFailure('cancelled', 'The document closed'));
        }
      }
    }

    void this.initializing.then(
      () => {
        if (!this.stopped) this.wire?.send(JSON.stringify({ jsonrpc: '2.0', method, params }));
      },
      () => {},
    );
  }

  watchDiagnostics(listener: () => void) {
    this.diagnosticRefresh.add(listener);

    return () => {
      this.diagnosticRefresh.delete(listener);
    };
  }

  refreshDiagnostics() {
    for (const refresh of this.diagnosticRefresh) refresh();
  }

  override cancelRequest(params: unknown) {
    for (const [id, request] of this.pending) {
      if (request.params === params) {
        this.cancel(id, new LspFailure('cancelled', 'The language server request was cancelled'));
      }
    }
  }

  override disconnect() {
    if (this.stopped) return;

    this.stopped = true;

    const error = new LspFailure('other', 'The language server stopped');

    this.rejectReady(error);

    for (const id of this.pending.keys()) this.settle(id, { ok: false, error });

    this.wire?.unsubscribe(this.receive);

    super.disconnect();
    this.initializing = Promise.reject(error);
    void this.initializing.catch(() => {});
  }
}
