import { delimiter, dirname, join } from 'node:path';

import { resolveEditorBinary } from '@/desktop/editor-binary';
import { safeEnvironment } from '@/server/processes/environment';
import { homeDirectory } from '@/server/runtime/home';
import { absoluteFolders } from '@/server/setup/search-path';

import { type LanguageServer } from './sessions';

const typeScript = (): LanguageServer | undefined => {
  try {
    // The native binary itself: the package's own `tsc` is a Node script, and Node may not be here.
    const manifest = Bun.resolveSync(
      `@typescript/typescript-${process.platform}-${process.arch}/package.json`,
      import.meta.dir,
    );

    return {
      name: 'TypeScript',
      provider: 'typescript',
      command: [join(dirname(manifest), 'lib/tsc'), '--lsp', '--stdio'],
    };
  } catch {
    // The bundled TypeScript server may not be installed in this checkout.

    return undefined;
  }
};

// Shipped with Visor as its platform's own native build, so it needs neither Node nor an install. It
// signs in as the owner already has in another editor, from what's under HOME.
const copilot = (): LanguageServer | undefined => {
  try {
    const manifest = Bun.resolveSync(
      `@github/copilot-language-server-${process.platform}-${process.arch}/package.json`,
      import.meta.dir,
    );

    return {
      name: 'GitHub Copilot',
      provider: 'copilot',
      command: [join(dirname(manifest), 'copilot-language-server'), '--stdio'],
      // Where its sign-in is, if the owner's moved their config folder.
      env: { PATH: absoluteFolders().join(delimiter), ...toolchainOf(['XDG_CONFIG_HOME']) },
    };
  } catch {
    // Copilot is optional and may not have a server for this platform.

    return undefined;
  }
};

type Installed = {
  name: string;
  install: string;
  /** What to run, the first one found winning. Never from the page, which only names a language. */
  commands: readonly (readonly [string, ...string[]])[];
  /** Where its own installer puts it, which a shell's PATH doesn't always include. */
  homeBins?: readonly string[];
  /** Where its toolchain is, when that's been moved from the default. Never anything secret. */
  toolchain?: readonly string[];
  /** Asks it to run before trusting it's there, since rustup leaves a stub for what isn't. */
  check?: readonly string[];
  light?: boolean;
  provider?: LanguageServer['provider'];
};

const EXTRACTED = 'vscode-langservers-extracted';

const INSTALLED: Record<string, Installed> = {
  rust: {
    name: 'Rust',
    install: 'rust-analyzer',
    commands: [['rust-analyzer']],
    homeBins: ['.cargo/bin'],
    toolchain: ['CARGO_HOME', 'RUSTUP_HOME'],
    check: ['--version'],
  },
  python: {
    name: 'Python',
    install: 'pyright or basedpyright',
    commands: [
      ['pyright-langserver', '--stdio'],
      ['basedpyright-langserver', '--stdio'],
    ],
  },
  go: {
    name: 'Go',
    install: 'gopls',
    commands: [['gopls']],
    homeBins: ['go/bin'],
    toolchain: ['GOPATH', 'GOMODCACHE'],
  },
  json: {
    name: 'JSON',
    install: EXTRACTED,
    commands: [['vscode-json-language-server', '--stdio']],
    light: true,
  },
  css: {
    name: 'CSS',
    provider: 'css',
    install: EXTRACTED,
    commands: [['vscode-css-language-server', '--stdio']],
    light: true,
  },
  html: {
    name: 'HTML',
    install: EXTRACTED,
    commands: [['vscode-html-language-server', '--stdio']],
    light: true,
  },
};

const CHECK_MS = 5_000;

const runs = async (
  executable: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
) => {
  const child = Bun.spawn([executable, ...args], {
    env: { ...safeEnvironment(), ...env },
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    timeout: CHECK_MS,
  });

  return (await child.exited) === 0;
};

type Lookup = Parameters<typeof resolveEditorBinary>[1];

const searchPath = (homeBins: readonly string[], home: string, path: string) =>
  [...absoluteFolders(path), ...homeBins.map((directory) => join(home, directory))].join(delimiter);

const findExecutable = async (binary: string, entry: Installed, lookup: Lookup) => {
  const home = lookup?.home ?? homeDirectory();
  const path = searchPath(entry.homeBins ?? [], home, lookup?.path ?? process.env.PATH ?? '');

  try {
    return await resolveEditorBinary(binary, { ...lookup, home, path });
  } catch {
    return undefined;
  }
};

const toolchainOf = (names: readonly string[]) =>
  Object.fromEntries(
    names.flatMap((name) => {
      const value = process.env[name];

      return value ? [[name, value]] : [];
    }),
  );

const installed = async (entry: Installed, lookup: Lookup): Promise<LanguageServer | undefined> => {
  for (const [binary, ...args] of entry.commands) {
    const executable = await findExecutable(binary, entry, lookup);

    if (!executable) continue;

    const env = {
      // What it runs, like `cargo`, is usually beside it, even if it was found outside PATH.
      PATH: [...absoluteFolders(), dirname(executable)].join(delimiter),
      ...toolchainOf(entry.toolchain ?? []),
    };

    if (!entry.check || (await runs(executable, entry.check, env)))
      return {
        name: entry.name,
        provider: entry.provider,
        light: entry.light,
        command: [executable, ...args],
        env,
      };
  }

  return undefined;
};

/** The server for a language, if there is one here. The language is all the page gets to choose. */
export const languageServer = async (language: string, lookup?: Lookup) => {
  if (language === 'typescript') return typeScript();

  if (language === 'copilot') return copilot();

  return Object.hasOwn(INSTALLED, language)
    ? installed(INSTALLED[language] as Installed, lookup)
    : undefined;
};

/** What to tell the owner about a language with no server, if it's one that could have one. */
export const noServerReason = (language: string) => {
  if (language === 'typescript') return 'Visor’s TypeScript language server is missing.';

  if (language === 'copilot') return 'Visor’s GitHub Copilot language server is missing.';

  if (!Object.hasOwn(INSTALLED, language)) return undefined;

  const { name, install } = INSTALLED[language] as Installed;

  return `No ${name} language server found. Install ${install}.`;
};
