import * as z from 'zod/mini';

import { isWebOrigin } from '../wire';

type EditorInfo = {
  id: string;
  name: string;
  description?: string;
  remoteOverSsh: boolean;
  remoteNeeds?: string;
};

export const EDITORS = [
  {
    id: 'system',
    name: 'System default',
    description: 'Projects open in Finder. Files use their default app.',
    remoteOverSsh: false,
  },
  {
    id: 'vscode',
    name: 'VS Code',
    remoteOverSsh: true,
    remoteNeeds: 'Requires VS Code’s Remote - SSH extension.',
  },
  { id: 'zed', name: 'Zed', remoteOverSsh: true },
  {
    id: 'neovim',
    name: 'Neovim',
    description: 'Files open in a new tab of your multiplexer through Multiplexer Links.',
    remoteOverSsh: false,
  },
] as const satisfies readonly EditorInfo[];

export const EditorIdSchema = z.literal(EDITORS.map((editor) => editor.id));

export type EditorId = z.infer<typeof EditorIdSchema>;

export const editorInfo = (id: EditorId): EditorInfo =>
  EDITORS.find((editor) => editor.id === id) ?? EDITORS[0];

export const EDITOR_LAUNCH_TIMEOUT_MS = 15_000;

export const InstalledEditorsSchema = z.array(EditorIdSchema).check(z.maxLength(EDITORS.length));

// Ports, keys and proxies belong in OpenSSH config, not a shell command or URL password.
export const SSH_HOST = {
  max: 253,
  pattern: /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9_][A-Za-z0-9_.-]*$/,
} as const;

const EditorHostSchema = z.object({
  origin: z.string().check(z.refine(isWebOrigin)),
  ssh: z.string().check(z.maxLength(SSH_HOST.max), z.regex(SSH_HOST.pattern)),
});

export type EditorHost = z.infer<typeof EditorHostSchema>;

const uniqueOrigins = (hosts: readonly EditorHost[]) =>
  new Set(hosts.map((host) => host.origin)).size === hosts.length;

export const EditorPreferencesSchema = z.object({
  editor: EditorIdSchema,
  hosts: z.array(EditorHostSchema).check(z.maxLength(100), z.refine(uniqueOrigins)),
});

export type EditorPreferences = z.infer<typeof EditorPreferencesSchema>;

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = { editor: 'system', hosts: [] };

export type EditorSelection = { folder: string; path?: string; line?: number };

export const EditorLineSchema = z.int().check(z.gt(0), z.lte(10_000_000));

const AbsolutePathSchema = z.string().check(
  z.minLength(2),
  z.maxLength(8192),
  z.startsWith('/'),
  z.refine((value) => !/[\p{Cc}\\]/u.test(value)),
  z.refine((value) => !value.split('/').some((part) => part === '..' || part === '.')),
);

const fileInProject = ({
  project,
  file,
  line,
}: {
  project: string;
  file?: string;
  line?: number;
}) =>
  (file === undefined || file.startsWith(`${project}/`)) &&
  (line === undefined || file !== undefined);

export const EditorTargetSchema = z
  .strictObject({
    project: AbsolutePathSchema.check(z.refine((value) => !value.endsWith('/'))),
    file: z.optional(AbsolutePathSchema),
    line: z.optional(EditorLineSchema),
  })
  .check(z.refine(fileInProject));

export type EditorTarget = z.infer<typeof EditorTargetSchema>;

type EditorBridge = {
  home: string;
  origins: readonly string[];
  preferences: () => Promise<EditorPreferences>;
  installed: () => Promise<EditorId[]>;
  save: (preferences: EditorPreferences) => Promise<EditorPreferences>;
  open: (selection: EditorSelection) => Promise<void>;
};

declare global {
  interface Window {
    visorEditor?: EditorBridge;
  }
}
